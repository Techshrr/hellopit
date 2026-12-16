import { and, eq, inArray } from "drizzle-orm";
import {
  removeSearchDocument,
  removeTopicSearchDocuments,
} from "@/modules/search";
import { systemClock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { enqueueOutboxEvent } from "@/shared/outbox";
import { DiscussionError } from "./errors";
import { computeTopicHotScore } from "./hot-score";
import { appends, replies, topics, tradeDetails } from "./schema";
import { TRADE_TOPIC_LEFT_ACTIVE_EVENT } from "./trade-service";

export interface TopicModerationMeta {
  id: number;
  publicId: string;
  nodeId: number;
  authorAccountId: number;
  topicType: string;
  status: string;
  isPinned: boolean;
  pinScope: string;
  pinPriority: number;
  pinExpiresAt: Date | null;
  isSunk: boolean;
  isLocked: boolean;
}

export interface ReplyModerationMeta {
  id: number;
  publicId: string;
  topicId: number;
  topicPublicId: string;
  nodeId: number;
  floor: number;
  authorAccountId: number;
  status: string;
}

export async function getTopicModerationMeta(
  db: Pick<Database, "select">,
  topicPublicId: string
): Promise<TopicModerationMeta | null> {
  const rows = await db
    .select({
      id: topics.id,
      publicId: topics.publicId,
      nodeId: topics.nodeId,
      authorAccountId: topics.authorAccountId,
      topicType: topics.topicType,
      status: topics.status,
      isPinned: topics.isPinned,
      pinScope: topics.pinScope,
      pinPriority: topics.pinPriority,
      pinExpiresAt: topics.pinExpiresAt,
      isSunk: topics.isSunk,
      isLocked: topics.isLocked,
    })
    .from(topics)
    .where(eq(topics.publicId, topicPublicId))
    .limit(1);

  return rows[0] ?? null;
}

export async function getReplyModerationMeta(
  db: Pick<Database, "select">,
  replyPublicId: string
): Promise<ReplyModerationMeta | null> {
  const rows = await db
    .select({
      id: replies.id,
      publicId: replies.publicId,
      topicId: replies.topicId,
      topicPublicId: topics.publicId,
      nodeId: topics.nodeId,
      floor: replies.floor,
      authorAccountId: replies.authorAccountId,
      status: replies.status,
    })
    .from(replies)
    .innerJoin(topics, eq(replies.topicId, topics.id))
    .where(eq(replies.publicId, replyPublicId))
    .limit(1);

  return rows[0] ?? null;
}

/**
 * 供 Moderation 模块受控更新置顶 / 下沉 / 锁定标记：绝不触碰 lastActiveAt，并在变更下沉时即时重算 hotScore。
 */
export async function setTopicModerationFlags(
  db: Database,
  input: {
    topicPublicId: string;
    isPinned?: boolean;
    pinScope?: "global" | "node";
    pinPriority?: number;
    pinExpiresAt?: Date | null;
    isSunk?: boolean;
    isLocked?: boolean;
    now?: Date;
  }
): Promise<{
  before: {
    isPinned: boolean;
    pinScope: string;
    pinPriority: number;
    pinExpiresAt: string | null;
    isSunk: boolean;
    isLocked: boolean;
  };
  after: {
    isPinned: boolean;
    pinScope: string;
    pinPriority: number;
    pinExpiresAt: string | null;
    isSunk: boolean;
    isLocked: boolean;
  };
  nodeId: number;
}> {
  const now = input.now ?? systemClock.now();
  return db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(topics)
      .where(eq(topics.publicId, input.topicPublicId))
      .for("update")
      .limit(1);

    const row = locked[0];
    if (!row || row.status === "purged") {
      throw new DiscussionError("TOPIC_NOT_FOUND", 404, "Topic 不存在");
    }

    const before = {
      isPinned: row.isPinned,
      pinScope: row.pinScope,
      pinPriority: row.pinPriority,
      pinExpiresAt: row.pinExpiresAt ? row.pinExpiresAt.toISOString() : null,
      isSunk: row.isSunk,
      isLocked: row.isLocked,
    };

    const nextIsPinned = input.isPinned ?? row.isPinned;
    const nextPinScope =
      nextIsPinned === false
        ? "node"
        : input.pinScope ?? (row.pinScope === "global" ? "global" : "node");
    const nextPinPriority =
      nextIsPinned === false
        ? 0
        : input.pinPriority !== undefined
          ? input.pinPriority
          : row.pinPriority;
    const nextPinExpiresAt =
      nextIsPinned === false
        ? null
        : input.pinExpiresAt !== undefined
          ? input.pinExpiresAt
          : row.pinExpiresAt;

    const after = {
      isPinned: nextIsPinned,
      pinScope: nextPinScope,
      pinPriority: nextPinPriority,
      pinExpiresAt: nextPinExpiresAt ? nextPinExpiresAt.toISOString() : null,
      isSunk: input.isSunk ?? row.isSunk,
      isLocked: input.isLocked ?? row.isLocked,
    };

    const hotScore =
      after.isSunk !== before.isSunk
        ? computeTopicHotScore({
            replyCount: row.replyCount,
            upvoteCount: row.upvoteCount,
            createdAt: row.createdAt,
            now,
            isSunk: after.isSunk,
          })
        : row.hotScore;

    await tx
      .update(topics)
      .set({
        isPinned: after.isPinned,
        pinScope: after.pinScope,
        pinPriority: after.pinPriority,
        pinExpiresAt: nextPinExpiresAt,
        isSunk: after.isSunk,
        isLocked: after.isLocked,
        hotScore,
        updatedAt: now,
      })
      .where(eq(topics.id, row.id));

    return { before, after, nodeId: row.nodeId };
  });
}

/**
 * 普通违规隐藏 Topic（Disputed 争议冻结中的 Trade Topic 严禁普通隐藏，必须保留公开警示页）。
 */
export async function hideTopicForModeration(
  db: Database,
  input: { topicPublicId: string; now?: Date }
): Promise<{ topicId: number; nodeId: number; previousStatus: string }> {
  const now = input.now ?? systemClock.now();
  const result = await db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(topics)
      .where(eq(topics.publicId, input.topicPublicId))
      .for("update")
      .limit(1);

    const row = locked[0];
    if (!row || row.status === "purged") {
      throw new DiscussionError("TOPIC_NOT_FOUND", 404, "Topic 不存在");
    }

    if (row.topicType === "trade") {
      const td = await tx
        .select({ id: tradeDetails.id, tradeStatus: tradeDetails.tradeStatus })
        .from(tradeDetails)
        .where(eq(tradeDetails.topicId, row.id))
        .for("update")
        .limit(1);
      if (td[0]?.tradeStatus === "Disputed") {
        throw new DiscussionError(
          "DISPUTED_TRADE_CANNOT_BE_HIDDEN",
          409,
          "处于 Disputed 争议冻结中的交易主题不适用普通隐藏规则，须保留公开警示页面"
        );
      }
      if (td[0]?.tradeStatus === "Active") {
        await tx
          .update(tradeDetails)
          .set({ tradeStatus: "Closed", updatedAt: now })
          .where(eq(tradeDetails.id, td[0].id));
        await enqueueOutboxEvent(tx, {
          eventType: TRADE_TOPIC_LEFT_ACTIVE_EVENT,
          idempotencyKey: `trade_topic_left_active:${row.id}:Hidden:${now.getTime()}`,
          payload: {
            topicId: row.id,
            topicPublicId: row.publicId,
            topicTitle: row.title,
            fromStatus: "Active",
            toStatus: "Closed",
            reason: "MODERATOR_HIDDEN",
            closedAt: now.toISOString(),
          },
          clock: { now: () => now, nowMs: () => now.getTime() },
        });
      }
    }

    const previousStatus = row.status;
    await tx
      .update(topics)
      .set({ status: "hidden", isLocked: true, updatedAt: now })
      .where(eq(topics.id, row.id));

    return { topicId: row.id, nodeId: row.nodeId, previousStatus };
  });

  await removeTopicSearchDocuments({ db }, input.topicPublicId);
  return result;
}

/**
 * 普通违规隐藏 Reply：保持楼层号永久不漂移，并立即从搜索索引剔除。
 */
export async function hideReplyForModeration(
  db: Database,
  input: { replyPublicId: string; now?: Date }
): Promise<{ replyId: number; topicId: number; floor: number; previousStatus: string }> {
  const now = input.now ?? systemClock.now();
  const result = await db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(replies)
      .where(eq(replies.publicId, input.replyPublicId))
      .for("update")
      .limit(1);

    const row = locked[0];
    if (!row || row.status === "purged") {
      throw new DiscussionError("REPLY_NOT_FOUND", 404, "回复不存在");
    }

    const previousStatus = row.status;
    await tx
      .update(replies)
      .set({ status: "hidden", updatedAt: now })
      .where(eq(replies.id, row.id));

    return {
      replyId: row.id,
      topicId: row.topicId,
      floor: row.floor,
      previousStatus,
    };
  });

  await removeSearchDocument({ db }, "reply", input.replyPublicId);
  return result;
}

/**
 * 法定/隐私不可逆物理清除 Topic（覆写原文/Append/联系方式、置为 purged、剔除索引，返回关联 ID 供清除媒体与缓存）。
 */
export async function purgeTopicInDatabase(
  db: Database,
  input: { topicPublicId: string; now?: Date }
): Promise<{
  topicId: number;
  topicPublicId: string;
  nodeId: number;
  previousStatus: string;
  replyIds: number[];
  replyPublicIds: string[];
}> {
  const now = input.now ?? systemClock.now();
  const res = await db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(topics)
      .where(eq(topics.publicId, input.topicPublicId))
      .for("update")
      .limit(1);

    const row = locked[0];
    if (!row) {
      throw new DiscussionError("TOPIC_NOT_FOUND", 404, "Topic 不存在");
    }

    const childReplies = await tx
      .select({ id: replies.id, publicId: replies.publicId })
      .from(replies)
      .where(eq(replies.topicId, row.id));
    const replyIds = childReplies.map((r) => r.id);
    const replyPublicIds = childReplies.map((r) => r.publicId);

    await tx
      .update(topics)
      .set({
        status: "purged",
        isLocked: true,
        title: "[已依法清除]",
        bodyMarkdown: "",
        bodyHtml: '<p class="hp-purged">该内容已依法清除。</p>',
        updatedAt: now,
      })
      .where(eq(topics.id, row.id));

    if (row.topicType === "trade") {
      await tx
        .update(tradeDetails)
        .set({ contactInfo: null, updatedAt: now })
        .where(eq(tradeDetails.topicId, row.id));
    }

    await tx
      .delete(appends)
      .where(and(eq(appends.targetType, "topic"), eq(appends.targetId, row.id)));

    if (replyIds.length > 0) {
      await tx
        .update(replies)
        .set({
          status: "purged",
          bodyMarkdown: "",
          bodyHtml: '<p class="hp-purged">该楼层内容已依法清除。</p>',
          updatedAt: now,
        })
        .where(inArray(replies.id, replyIds));

      await tx
        .delete(appends)
        .where(and(eq(appends.targetType, "reply"), inArray(appends.targetId, replyIds)));
    }

    return {
      topicId: row.id,
      topicPublicId: row.publicId,
      nodeId: row.nodeId,
      previousStatus: row.status,
      replyIds,
      replyPublicIds,
    };
  });

  await removeTopicSearchDocuments({ db }, input.topicPublicId);
  return res;
}

/**
 * 法定/隐私不可逆物理清除单条 Reply（永久保留 floor 编号不漂移）。
 */
export async function purgeReplyInDatabase(
  db: Database,
  input: { replyPublicId: string; now?: Date }
): Promise<{
  replyId: number;
  replyPublicId: string;
  topicPublicId: string;
  nodeId: number;
  floor: number;
  previousStatus: string;
}> {
  const now = input.now ?? systemClock.now();
  const res = await db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(replies)
      .where(eq(replies.publicId, input.replyPublicId))
      .for("update")
      .limit(1);

    const row = locked[0];
    if (!row) {
      throw new DiscussionError("REPLY_NOT_FOUND", 404, "回复不存在");
    }

    const parentRows = await tx
      .select({ publicId: topics.publicId, nodeId: topics.nodeId })
      .from(topics)
      .where(eq(topics.id, row.topicId))
      .limit(1);
    const parent = parentRows[0];
    if (!parent) {
      throw new DiscussionError("TOPIC_NOT_FOUND", 404, "所属 Topic 不存在");
    }

    await tx
      .update(replies)
      .set({
        status: "purged",
        bodyMarkdown: "",
        bodyHtml: '<p class="hp-purged">该楼层内容已依法清除。</p>',
        updatedAt: now,
      })
      .where(eq(replies.id, row.id));

    await tx
      .delete(appends)
      .where(and(eq(appends.targetType, "reply"), eq(appends.targetId, row.id)));

    return {
      replyId: row.id,
      replyPublicId: row.publicId,
      topicPublicId: parent.publicId,
      nodeId: parent.nodeId,
      floor: row.floor,
      previousStatus: row.status,
    };
  });

  await removeSearchDocument({ db }, "reply", input.replyPublicId);
  return res;
}
