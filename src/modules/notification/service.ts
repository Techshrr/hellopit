import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type Redis from "ioredis";
import { listTopicWatcherAccountIds } from "@/modules/engagement";
import {
  getAccountEmailContactForNotification,
  getPublicAuthorsByIds,
  resolveMentions,
} from "@/modules/identity";
import { createMailAdapter, type MailAdapter } from "@/shared/adapters";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import { deliverOutboxEmailJob } from "./email-dispatch-service";
import {
  publishNotificationSignal,
  topicRepliesChannel,
  userNotificationChannel,
} from "./pubsub";
import { notifications } from "./schema";
import type { NotificationType, PublicNotificationItem } from "./types";

export interface NotificationDeps {
  db: Database;
  redis?: Redis;
  clock?: Clock;
  mailAdapter?: MailAdapter;
  appUrl?: string;
}

export interface ReplyCreatedNotificationPayload {
  topicId: number;
  topicPublicId: string;
  topicTitle: string;
  topicAuthorAccountId: number;
  replyPublicId: string;
  floor: number;
  replyAuthorAccountId: number;
  bodyMarkdown: string;
}

export interface UpvoteNotificationPayload {
  targetType: "topic" | "reply";
  targetPublicId: string;
  topicPublicId: string;
  floor: number | null;
  recipientAccountId: number;
  voterAccountId: number;
  titleExcerpt: string;
}

function extractMentionUsernames(markdown: string): string[] {
  const matches = markdown.match(/@([A-Za-z0-9_]{3,20})/g) ?? [];
  return Array.from(new Set(matches.map((m) => m.slice(1))));
}

function toExcerpt(raw: string, maxLen = 140): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean;
}

export async function getUnreadNotificationCount(
  db: Pick<Database, "select">,
  recipientAccountId: number
): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(notifications)
    .where(
      and(
        eq(notifications.recipientAccountId, recipientAccountId),
        isNull(notifications.readAt)
      )
    );
  return Number(rows[0]?.count ?? 0);
}

/**
 * 消费回复创建 Outbox 事件：
 * 生成持久化通知（优先级 mention > reply > watch_reply，去重且严禁自通知）并推送 SSE 信号。
 */
export async function handleReplyCreatedNotification(
  deps: NotificationDeps,
  payload: ReplyCreatedNotificationPayload
): Promise<{ notifiedCount: number }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  const mentionUsernames = extractMentionUsernames(payload.bodyMarkdown);
  const [watcherIds, resolvedMentions] = await Promise.all([
    listTopicWatcherAccountIds(deps.db, payload.topicId),
    mentionUsernames.length > 0
      ? resolveMentions(deps.db, mentionUsernames)
      : Promise.resolve(new Map()),
  ]);

  const recipientTypeMap = new Map<number, NotificationType>();

  for (const watcherId of watcherIds) {
    if (watcherId !== payload.replyAuthorAccountId) {
      recipientTypeMap.set(watcherId, "watch_reply");
    }
  }
  if (payload.topicAuthorAccountId !== payload.replyAuthorAccountId) {
    recipientTypeMap.set(payload.topicAuthorAccountId, "reply");
  }
  for (const m of resolvedMentions.values()) {
    if (m.accountId !== payload.replyAuthorAccountId) {
      recipientTypeMap.set(m.accountId, "mention");
    }
  }

  const excerpt = toExcerpt(payload.bodyMarkdown);
  const createdRecords: Array<{
    recipientAccountId: number;
    notificationId: number;
    type: NotificationType;
  }> = [];

  for (const [recipientAccountId, type] of recipientTypeMap.entries()) {
    const inserted = await withPublicIdCollisionRetry(async (publicId) => {
      const title =
        type === "mention"
          ? `在「${payload.topicTitle}」#${payload.floor} 中 @提到了你`
          : type === "reply"
            ? `回复了你的主题「${payload.topicTitle}」#${payload.floor}`
            : `你关注的主题「${payload.topicTitle}」新增回复 #${payload.floor}`;

      const rows = await deps.db
        .insert(notifications)
        .values({
          publicId,
          recipientAccountId,
          type,
          actorAccountId: payload.replyAuthorAccountId,
          topicPublicId: payload.topicPublicId,
          replyPublicId: payload.replyPublicId,
          floor: payload.floor,
          aggregateKey: null,
          aggregateCount: 1,
          title: title.slice(0, 200),
          excerpt,
          readAt: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: notifications.id });

      return rows[0]!;
    });

    createdRecords.push({ recipientAccountId, notificationId: inserted.id, type });
  }

  // 向所有收件人推送个人通知更新信号，并向正在阅读该主题的连接推送新回复提示信号
  await Promise.all([
    ...createdRecords.map(async ({ recipientAccountId, notificationId }) => {
      const unreadCount = await getUnreadNotificationCount(deps.db, recipientAccountId);
      await publishNotificationSignal(
        deps.redis,
        userNotificationChannel(recipientAccountId),
        {
          kind: "notification",
          notificationId,
          unreadCount,
          topicPublicId: payload.topicPublicId,
          replyPublicId: payload.replyPublicId,
          floor: payload.floor,
        }
      );
    }),
    publishNotificationSignal(
      deps.redis,
      topicRepliesChannel(payload.topicPublicId),
      {
        kind: "topic_reply",
        topicPublicId: payload.topicPublicId,
        replyPublicId: payload.replyPublicId,
        floor: payload.floor,
      }
    ),
  ]);

  // 场景 #60-#62：在站内通知与 SSE 完成后投递可选社区活动邮件（退订绝不影响站内通知）
  if (createdRecords.length > 0) {
    const actorMap = await getPublicAuthorsByIds(deps.db, [payload.replyAuthorAccountId]).catch(
      () => new Map()
    );
    const actorUsername =
      actorMap.get(payload.replyAuthorAccountId)?.username ?? "member";
    const appUrl = (deps.appUrl ?? getEnv().APP_URL).replace(/\/+$/, "");
    const mailAdapter = deps.mailAdapter ?? createMailAdapter();
    const topicFloorUrl = `${appUrl}/t/${payload.topicPublicId}?floor=${payload.floor}#floor-${payload.floor}`;

    await Promise.all(
      createdRecords.map(async ({ recipientAccountId, type }) => {
        const contact = await getAccountEmailContactForNotification(
          deps.db,
          recipientAccountId
        ).catch(() => null);
        if (!contact || !contact.email || !contact.emailVerified) {
          return;
        }
        const eventType =
          type === "mention"
            ? "notification.community.mention.v1"
            : type === "reply"
              ? "notification.community.reply.v1"
              : "notification.community.watch.v1";

        await deliverOutboxEmailJob(
          {
            db: deps.db,
            redis: deps.redis,
            mailAdapter,
            clock,
            appUrl,
          },
          {
            eventType,
            idempotencyKey: `community-mail:${eventType}:${payload.replyPublicId}:${recipientAccountId}`,
            to: contact.email,
            recipientAccountId: contact.accountId,
            locale: contact.locale,
            timeZone: contact.timeZone,
            variables: {
              topicTitle: payload.topicTitle,
              floor: payload.floor,
              actorUsername,
              topicFloorUrl,
            },
          }
        ).catch(() => undefined);
      })
    );
  }

  return { notifiedCount: createdRecords.length };
}

/**
 * 消费 Upvote Outbox 事件：对同一 Topic / Reply 的赞同通知执行原子聚合更新，防止刷屏轰炸。
 */
export async function handleUpvoteNotification(
  deps: NotificationDeps,
  payload: UpvoteNotificationPayload
): Promise<{ aggregated: boolean; aggregateCount: number; notificationId: number | null }> {
  if (payload.recipientAccountId === payload.voterAccountId) {
    return { aggregated: false, aggregateCount: 0, notificationId: null };
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const aggregateKey = `upvote:${payload.targetType}:${payload.targetPublicId}`;

  const upserted = await deps.db.transaction(async (tx) => {
    const lockKey = `notify_agg:${payload.recipientAccountId}:${aggregateKey}`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);

    const existing = await tx
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.recipientAccountId, payload.recipientAccountId),
          eq(notifications.aggregateKey, aggregateKey)
        )
      )
      .limit(1);

    const row = existing[0];
    if (row) {
      const nextCount = row.aggregateCount + 1;
      const targetLabel =
        payload.targetType === "topic" ? "主题" : `回复 #${payload.floor ?? ""}`;
      const title = `${nextCount} 次赞同了你的${targetLabel}「${payload.titleExcerpt}」`.slice(
        0,
        200
      );

      await tx
        .update(notifications)
        .set({
          actorAccountId: payload.voterAccountId,
          aggregateCount: nextCount,
          title,
          readAt: null,
          updatedAt: now,
        })
        .where(eq(notifications.id, row.id));

      return { id: row.id, aggregateCount: nextCount };
    }

    const inserted = await withPublicIdCollisionRetry(async (publicId) => {
      const targetLabel =
        payload.targetType === "topic" ? "主题" : `回复 #${payload.floor ?? ""}`;
      const title = `赞同了你的${targetLabel}「${payload.titleExcerpt}」`.slice(0, 200);

      const rows = await tx
        .insert(notifications)
        .values({
          publicId,
          recipientAccountId: payload.recipientAccountId,
          type: "upvote_aggregate",
          actorAccountId: payload.voterAccountId,
          topicPublicId: payload.topicPublicId,
          replyPublicId:
            payload.targetType === "reply" ? payload.targetPublicId : null,
          floor: payload.floor,
          aggregateKey,
          aggregateCount: 1,
          title,
          excerpt: "",
          readAt: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: notifications.id, aggregateCount: notifications.aggregateCount });

      return rows[0]!;
    });

    return inserted;
  });

  const unreadCount = await getUnreadNotificationCount(
    deps.db,
    payload.recipientAccountId
  );
  await publishNotificationSignal(
    deps.redis,
    userNotificationChannel(payload.recipientAccountId),
    {
      kind: "notification",
      notificationId: upserted.id,
      unreadCount,
      topicPublicId: payload.topicPublicId,
      replyPublicId:
        payload.targetType === "reply" ? payload.targetPublicId : undefined,
      floor: payload.floor ?? undefined,
    }
  );

  // 场景 #63：同对象按小时桶聚合发送社区赞同聚合邮件（不逐赞发信轰炸，退订绝不影响站内通知）
  const contact = await getAccountEmailContactForNotification(
    deps.db,
    payload.recipientAccountId
  ).catch(() => null);
  if (contact && contact.email && contact.emailVerified) {
    const appUrl = (deps.appUrl ?? getEnv().APP_URL).replace(/\/+$/, "");
    const mailAdapter = deps.mailAdapter ?? createMailAdapter();
    const hourBucket = now.toISOString().slice(0, 13);
    const targetUrl =
      payload.targetType === "reply" && payload.floor
        ? `${appUrl}/t/${payload.topicPublicId}?floor=${payload.floor}#floor-${payload.floor}`
        : `${appUrl}/t/${payload.topicPublicId}`;

    await deliverOutboxEmailJob(
      {
        db: deps.db,
        redis: deps.redis,
        mailAdapter,
        clock,
        appUrl,
      },
      {
        eventType: "notification.community.upvote_agg.v1",
        idempotencyKey: `upvote-agg-mail:${payload.recipientAccountId}:${aggregateKey}:${hourBucket}`,
        to: contact.email,
        recipientAccountId: contact.accountId,
        locale: contact.locale,
        timeZone: contact.timeZone,
        variables: {
          targetSummary: payload.titleExcerpt || payload.topicPublicId,
          aggregateCount: upserted.aggregateCount,
          targetUrl,
        },
      }
    ).catch(() => undefined);
  }

  return {
    aggregated: true,
    aggregateCount: upserted.aggregateCount,
    notificationId: upserted.id,
  };
}

export async function listNotifications(
  db: Database,
  recipientAccountId: number,
  options: {
    afterId?: number;
    unreadOnly?: boolean;
    type?: NotificationType;
    limit?: number;
  } = {}
): Promise<{
  items: PublicNotificationItem[];
  unreadCount: number;
}> {
  const limit = Math.min(100, Math.max(1, options.limit ?? 30));
  const conditions = [eq(notifications.recipientAccountId, recipientAccountId)];

  if (options.afterId && options.afterId > 0) {
    conditions.push(gt(notifications.id, options.afterId));
  }
  if (options.unreadOnly) {
    conditions.push(isNull(notifications.readAt));
  }
  if (options.type) {
    conditions.push(eq(notifications.type, options.type));
  }

  const [rows, unreadCount] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(and(...conditions))
      .orderBy(desc(notifications.updatedAt), desc(notifications.id))
      .limit(limit),
    getUnreadNotificationCount(db, recipientAccountId),
  ]);

  const actorIds = Array.from(
    new Set(
      rows
        .map((r) => r.actorAccountId)
        .filter((id): id is number => typeof id === "number" && id > 0)
    )
  );
  const authorMap =
    actorIds.length > 0 ? await getPublicAuthorsByIds(db, actorIds) : new Map();

  const items: PublicNotificationItem[] = rows.map((row) => {
    const actor = row.actorAccountId ? authorMap.get(row.actorAccountId) : null;
    return {
      id: row.id,
      publicId: row.publicId,
      type: row.type as NotificationType,
      actorDisplayName: actor?.displayName ?? "系统",
      actorUsername: actor?.username ?? null,
      topicPublicId: row.topicPublicId,
      replyPublicId: row.replyPublicId,
      floor: row.floor,
      aggregateCount: row.aggregateCount,
      title: row.title,
      excerpt: row.excerpt,
      readAt: row.readAt ? row.readAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  });

  return { items, unreadCount };
}

export async function markNotificationsRead(
  db: Database,
  recipientAccountId: number,
  options: { publicIds?: string[]; all?: boolean; now?: Date }
): Promise<{ updatedCount: number; unreadCount: number }> {
  const now = options.now ?? systemClock.now();
  const conditions = [
    eq(notifications.recipientAccountId, recipientAccountId),
    isNull(notifications.readAt),
  ];

  if (!options.all) {
    const ids = options.publicIds?.filter((id) => id.trim().length > 0) ?? [];
    if (ids.length === 0) {
      const unreadCount = await getUnreadNotificationCount(db, recipientAccountId);
      return { updatedCount: 0, unreadCount };
    }
    conditions.push(inArray(notifications.publicId, ids));
  }

  const updated = await db
    .update(notifications)
    .set({ readAt: now, updatedAt: now })
    .where(and(...conditions))
    .returning({ id: notifications.id });

  const unreadCount = await getUnreadNotificationCount(db, recipientAccountId);
  return { updatedCount: updated.length, unreadCount };
}

/**
 * 供 T20 法定物理清除脱敏受影响对象在通知表中的敏感标题/摘要。
 */
export async function redactNotificationsForTarget(
  db: Pick<Database, "update">,
  input: { targetType: "topic" | "reply"; targetPublicId: string; now?: Date }
): Promise<number> {
  const now = input.now ?? systemClock.now();
  const cond =
    input.targetType === "topic"
      ? eq(notifications.topicPublicId, input.targetPublicId)
      : eq(notifications.replyPublicId, input.targetPublicId);

  const updated = await db
    .update(notifications)
    .set({
      title: "[相关内容已清除]",
      excerpt: "",
      updatedAt: now,
    })
    .where(cond)
    .returning({ id: notifications.id });

  return updated.length;
}
