import { and, asc, eq, inArray } from "drizzle-orm";
import {
  assertMerchantTradeAccess,
  getMerchantOperatingStatusById,
  MerchantError,
} from "@/modules/merchant";
import { listNodesByIds } from "@/modules/taxonomy";
import { systemClock } from "@/shared/clock";
import { getValidatedV1Defaults } from "@/shared/config/v1-defaults";
import type { Database } from "@/shared/db";
import { enqueueOutboxEvent } from "@/shared/outbox";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  publicGlobalChannel,
  publicNodeChannel,
  publicTabChannel,
  publicTopicChannel,
  publishRealtimeEvent,
} from "@/shared/realtime";
import { DiscussionError } from "./errors";
import { enhanceDiscussionRefsHtml, renderSafeMarkdown } from "./markdown";
import { appends, replies, topics, tradeDetails } from "./schema";
import { syncReplySearchIndex, syncTopicSearchIndex } from "./search-sync";
import type { DiscussionDeps } from "./service";
import { TRADE_TOPIC_LEFT_ACTIVE_EVENT } from "./trade-service";

export interface PublicAppendItem {
  publicId: string;
  seq: number;
  bodyMarkdown: string;
  bodyHtml: string;
  createdAt: string;
}

/**
 * 批量读取 Topic 或 Reply 挂载的不可变 Append 列表，按 targetId 分组并保持 seq 升序。
 */
export async function listAppendsByTargets(
  db: Pick<Database, "select">,
  targetType: "topic" | "reply",
  targetIds: number[]
): Promise<Map<number, PublicAppendItem[]>> {
  const uniqueIds = Array.from(
    new Set(targetIds.filter((id) => Number.isInteger(id) && id > 0))
  );
  const grouped = new Map<number, PublicAppendItem[]>();
  if (uniqueIds.length === 0) {
    return grouped;
  }

  const rows = await db
    .select()
    .from(appends)
    .where(and(eq(appends.targetType, targetType), inArray(appends.targetId, uniqueIds)))
    .orderBy(asc(appends.targetId), asc(appends.seq));

  for (const row of rows) {
    const list = grouped.get(row.targetId) ?? [];
    list.push({
      publicId: row.publicId,
      seq: row.seq,
      bodyMarkdown: row.bodyMarkdown,
      bodyHtml: row.bodyHtml,
      createdAt: row.createdAt.toISOString(),
    });
    grouped.set(row.targetId, list);
  }

  return grouped;
}

function assertWithinEditWindow(
  createdAt: Date,
  now: Date,
  editWindowMinutes: number
): void {
  const windowMs = editWindowMinutes * 60 * 1000;
  if (now.getTime() - createdAt.getTime() > windowMs) {
    throw new DiscussionError(
      "EDIT_WINDOW_EXPIRED",
      403,
      `超过 ${editWindowMinutes} 分钟限时窗口，请改用 Append 追加补充说明`
    );
  }
}

/**
 * 限时编辑 Topic：仅作者在可配置窗口（默认 10 分钟）内且尚无任何 Reply 时允许；绝不修改 lastActiveAt。
 */
export async function editTopic(
  deps: DiscussionDeps,
  input: {
    topicPublicId: string;
    actorAccountId: number;
    actorTrustLevel: number;
    title?: string;
    bodyMarkdown: string;
  }
): Promise<{ publicId: string; title: string; bodyHtml: string; editedAt: string }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const defaults = getValidatedV1Defaults();
  const bodyMarkdown = input.bodyMarkdown.trim();

  if (bodyMarkdown.length < 1 || bodyMarkdown.length > 50_000) {
    throw new DiscussionError("INVALID_BODY", 400, "正文内容不能为空且不得超过 50,000 字符");
  }
  const nextTitle = input.title?.trim();
  if (nextTitle !== undefined && (nextTitle.length < 3 || nextTitle.length > 160)) {
    throw new DiscussionError("INVALID_TITLE", 400, "Topic 标题长度需在 3 到 160 个字符之间");
  }

  const rendered = renderSafeMarkdown(bodyMarkdown, {
    appOrigin: deps.appUrl,
    mediaOrigin: deps.mediaPublicBaseUrl,
  });

  if (input.actorTrustLevel <= 0 && !(deps.tl0AllowExternalLinks ?? false) && rendered.externalLinkCount > 0) {
    throw new DiscussionError(
      "TL0_EXTERNAL_LINK_RESTRICTED",
      403,
      "TL0 新手成员暂不允许在正文内发布外部链接"
    );
  }

  const enhancedHtml = await enhanceDiscussionRefsHtml(rendered.html, deps.db);

  return deps.db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(topics)
      .where(eq(topics.publicId, input.topicPublicId))
      .for("update")
      .limit(1);

    const topic = locked[0];
    if (!topic || topic.status === "hidden" || topic.status === "purged") {
      throw new DiscussionError("TOPIC_NOT_FOUND", 404, "Topic 不存在");
    }
    if (topic.status !== "active") {
      throw new DiscussionError("TOPIC_NOT_EDITABLE", 409, "当前状态下的 Topic 不可编辑");
    }
    if (topic.authorAccountId !== input.actorAccountId) {
      throw new DiscussionError("FORBIDDEN", 403, "无权编辑他人的 Topic");
    }
    if (topic.isLocked) {
      throw new DiscussionError("TOPIC_LOCKED", 403, "Topic 已被锁定，无法编辑");
    }

    assertWithinEditWindow(topic.createdAt, now, defaults.editWindowMinutes);

    if (topic.maxFloor > 0 || topic.replyCount > 0) {
      throw new DiscussionError(
        "TOPIC_HAS_REPLIES",
        409,
        "Topic 已有 Reply 后不允许再编辑原文，请通过 Append 追加补充"
      );
    }

    const finalTitle = nextTitle ?? topic.title;
    await tx
      .update(topics)
      .set({
        title: finalTitle,
        bodyMarkdown,
        bodyHtml: enhancedHtml,
        editedAt: now,
        updatedAt: now,
      })
      .where(eq(topics.id, topic.id));

    return {
      id: topic.id,
      nodeId: topic.nodeId,
      publicId: topic.publicId,
      title: finalTitle,
      bodyHtml: enhancedHtml,
      editedAt: now.toISOString(),
    };
  }).then(async (res) => {
    await syncTopicSearchIndex(deps.db, res.id);
    const nodes = await listNodesByIds(deps.db, [res.nodeId]).catch(() => []);
    const node = nodes[0];
    await publishRealtimeEvent(
      [
        publicTopicChannel(res.publicId),
        publicGlobalChannel(),
        ...(node ? [publicNodeChannel(node.slug), publicTabChannel(node.tabSlug)] : []),
      ],
      "topic.updated",
      "community",
      {
        action: "edited",
        topicPublicId: res.publicId,
        title: res.title,
        editedAt: res.editedAt,
      },
      deps.redis
    );
    return {
      publicId: res.publicId,
      title: res.title,
      bodyHtml: res.bodyHtml,
      editedAt: res.editedAt,
    };
  });
}

/**
 * 限时撤回 Topic：仅作者在窗口内且尚无任何 Reply 时允许；保留占位与历史记录，不做物理删除。
 */
export async function withdrawTopic(
  deps: Pick<DiscussionDeps, "db" | "clock">,
  input: { topicPublicId: string; actorAccountId: number }
): Promise<{ publicId: string; status: "withdrawn"; withdrawnAt: string }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const defaults = getValidatedV1Defaults();

  return deps.db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(topics)
      .where(eq(topics.publicId, input.topicPublicId))
      .for("update")
      .limit(1);

    const topic = locked[0];
    if (!topic || topic.status === "hidden" || topic.status === "purged") {
      throw new DiscussionError("TOPIC_NOT_FOUND", 404, "Topic 不存在");
    }
    if (topic.status === "withdrawn") {
      throw new DiscussionError("ALREADY_WITHDRAWN", 409, "该 Topic 已被撤回");
    }
    if (topic.authorAccountId !== input.actorAccountId) {
      throw new DiscussionError("FORBIDDEN", 403, "无权撤回他人的 Topic");
    }
    if (topic.isLocked) {
      throw new DiscussionError("TOPIC_LOCKED", 403, "Topic 已被锁定，无法撤回");
    }

    assertWithinEditWindow(topic.createdAt, now, defaults.editWindowMinutes);

    if (topic.maxFloor > 0 || topic.replyCount > 0) {
      throw new DiscussionError(
        "TOPIC_HAS_REPLIES",
        409,
        "已有 Reply 后禁止撤回 Topic"
      );
    }

    await tx
      .update(topics)
      .set({
        status: "withdrawn",
        withdrawnAt: now,
        updatedAt: now,
      })
      .where(eq(topics.id, topic.id));

    if (topic.topicType === "trade") {
      const tdRows = await tx
        .select({ id: tradeDetails.id, tradeStatus: tradeDetails.tradeStatus })
        .from(tradeDetails)
        .where(eq(tradeDetails.topicId, topic.id))
        .for("update")
        .limit(1);
      if (tdRows[0]?.tradeStatus === "Active") {
        await tx
          .update(tradeDetails)
          .set({ tradeStatus: "Closed", updatedAt: now })
          .where(eq(tradeDetails.id, tdRows[0].id));
        await enqueueOutboxEvent(tx, {
          eventType: TRADE_TOPIC_LEFT_ACTIVE_EVENT,
          idempotencyKey: `trade_topic_left_active:${topic.id}:Withdrawn:${now.getTime()}`,
          payload: {
            topicId: topic.id,
            topicPublicId: topic.publicId,
            topicTitle: topic.title,
            fromStatus: "Active",
            toStatus: "Closed",
            reason: "AUTHOR_WITHDRAWN",
            closedAt: now.toISOString(),
          },
          clock: { now: () => now, nowMs: () => now.getTime() },
        });
      }
    }

    return {
      id: topic.id,
      nodeId: topic.nodeId,
      publicId: topic.publicId,
      status: "withdrawn" as const,
      withdrawnAt: now.toISOString(),
    };
  }).then(async (res) => {
    await syncTopicSearchIndex(deps.db, res.id);
    const nodes = await listNodesByIds(deps.db, [res.nodeId]).catch(() => []);
    const node = nodes[0];
    await publishRealtimeEvent(
      [
        publicTopicChannel(res.publicId),
        publicGlobalChannel(),
        ...(node ? [publicNodeChannel(node.slug), publicTabChannel(node.tabSlug)] : []),
      ],
      "topic.updated",
      "community",
      {
        action: "withdrawn",
        topicPublicId: res.publicId,
        status: res.status,
        withdrawnAt: res.withdrawnAt,
      }
    );
    return {
      publicId: res.publicId,
      status: res.status,
      withdrawnAt: res.withdrawnAt,
    };
  });
}

/**
 * 限时编辑 Reply：仅作者在自身可配置窗口（默认 10 分钟）内允许，不受后续楼层是否产生影响；绝不顶帖。
 */
export async function editReply(
  deps: DiscussionDeps,
  input: {
    replyPublicId: string;
    actorAccountId: number;
    actorTrustLevel: number;
    bodyMarkdown: string;
  }
): Promise<{ publicId: string; floor: number; bodyHtml: string; editedAt: string }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const defaults = getValidatedV1Defaults();
  const bodyMarkdown = input.bodyMarkdown.trim();

  if (bodyMarkdown.length < 1 || bodyMarkdown.length > 20_000) {
    throw new DiscussionError("INVALID_BODY", 400, "回复正文不能为空且不得超过 20,000 字符");
  }

  const rendered = renderSafeMarkdown(bodyMarkdown, {
    appOrigin: deps.appUrl,
    mediaOrigin: deps.mediaPublicBaseUrl,
  });

  if (input.actorTrustLevel <= 0 && !(deps.tl0AllowExternalLinks ?? false) && rendered.externalLinkCount > 0) {
    throw new DiscussionError(
      "TL0_EXTERNAL_LINK_RESTRICTED",
      403,
      "TL0 新手成员暂不允许在回复中发布外部链接"
    );
  }

  const enhancedHtml = await enhanceDiscussionRefsHtml(rendered.html, deps.db);

  return deps.db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(replies)
      .where(eq(replies.publicId, input.replyPublicId))
      .for("update")
      .limit(1);

    const reply = locked[0];
    if (!reply || reply.status === "hidden" || reply.status === "purged") {
      throw new DiscussionError("REPLY_NOT_FOUND", 404, "回复不存在");
    }
    if (reply.status !== "active") {
      throw new DiscussionError("REPLY_NOT_EDITABLE", 409, "当前状态下的回复不可编辑");
    }
    if (reply.authorAccountId !== input.actorAccountId) {
      throw new DiscussionError("FORBIDDEN", 403, "无权编辑他人的回复");
    }

    const parentTopics = await tx
      .select({ status: topics.status, isLocked: topics.isLocked })
      .from(topics)
      .where(eq(topics.id, reply.topicId))
      .limit(1);
    const parentTopic = parentTopics[0];
    if (!parentTopic || parentTopic.status !== "active") {
      throw new DiscussionError("TOPIC_NOT_FOUND", 404, "所属 Topic 当前不可操作");
    }
    if (parentTopic.isLocked) {
      throw new DiscussionError("TOPIC_LOCKED", 403, "所属 Topic 已被锁定，无法编辑回复");
    }

    assertWithinEditWindow(reply.createdAt, now, defaults.editWindowMinutes);

    await tx
      .update(replies)
      .set({
        bodyMarkdown,
        bodyHtml: enhancedHtml,
        editedAt: now,
        updatedAt: now,
      })
      .where(eq(replies.id, reply.id));

    return {
      id: reply.id,
      topicId: reply.topicId,
      publicId: reply.publicId,
      floor: reply.floor,
      bodyHtml: enhancedHtml,
      editedAt: now.toISOString(),
    };
  }).then(async (res) => {
    await syncReplySearchIndex(deps.db, res.id);
    const parentRows = await deps.db
      .select({ publicId: topics.publicId })
      .from(topics)
      .where(eq(topics.id, res.topicId))
      .limit(1)
      .catch(() => []);
    if (parentRows[0]?.publicId) {
      await publishRealtimeEvent(
        publicTopicChannel(parentRows[0].publicId),
        "topic.updated",
        "community",
        {
          action: "reply_edited",
          topicPublicId: parentRows[0].publicId,
          replyPublicId: res.publicId,
          floor: res.floor,
          editedAt: res.editedAt,
        },
        deps.redis
      );
    }
    return {
      publicId: res.publicId,
      floor: res.floor,
      bodyHtml: res.bodyHtml,
      editedAt: res.editedAt,
    };
  });
}

/**
 * 限时撤回 Reply：仅作者在自身窗口内允许，不受后续楼层产生影响；软删除占位并永久保留楼层号。
 */
export async function withdrawReply(
  deps: Pick<DiscussionDeps, "db" | "clock">,
  input: { replyPublicId: string; actorAccountId: number }
): Promise<{ publicId: string; floor: number; status: "withdrawn"; withdrawnAt: string }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const defaults = getValidatedV1Defaults();

  return deps.db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(replies)
      .where(eq(replies.publicId, input.replyPublicId))
      .for("update")
      .limit(1);

    const reply = locked[0];
    if (!reply || reply.status === "hidden" || reply.status === "purged") {
      throw new DiscussionError("REPLY_NOT_FOUND", 404, "回复不存在");
    }
    if (reply.status === "withdrawn") {
      throw new DiscussionError("ALREADY_WITHDRAWN", 409, "该楼层已被撤回");
    }
    if (reply.authorAccountId !== input.actorAccountId) {
      throw new DiscussionError("FORBIDDEN", 403, "无权撤回他人的回复");
    }

    const parentTopics = await tx
      .select({ status: topics.status, isLocked: topics.isLocked })
      .from(topics)
      .where(eq(topics.id, reply.topicId))
      .limit(1);
    const parentTopic = parentTopics[0];
    if (!parentTopic || parentTopic.status !== "active") {
      throw new DiscussionError("TOPIC_NOT_FOUND", 404, "所属 Topic 当前不可操作");
    }
    if (parentTopic.isLocked) {
      throw new DiscussionError("TOPIC_LOCKED", 403, "所属 Topic 已被锁定，无法撤回回复");
    }

    assertWithinEditWindow(reply.createdAt, now, defaults.editWindowMinutes);

    await tx
      .update(replies)
      .set({
        status: "withdrawn",
        withdrawnAt: now,
        updatedAt: now,
      })
      .where(eq(replies.id, reply.id));

    return {
      id: reply.id,
      topicId: reply.topicId,
      publicId: reply.publicId,
      floor: reply.floor,
      status: "withdrawn" as const,
      withdrawnAt: now.toISOString(),
    };
  }).then(async (res) => {
    await syncReplySearchIndex(deps.db, res.id);
    const parentRows = await deps.db
      .select({ publicId: topics.publicId })
      .from(topics)
      .where(eq(topics.id, res.topicId))
      .limit(1)
      .catch(() => []);
    if (parentRows[0]?.publicId) {
      await publishRealtimeEvent(
        publicTopicChannel(parentRows[0].publicId),
        "topic.updated",
        "community",
        {
          action: "reply_withdrawn",
          topicPublicId: parentRows[0].publicId,
          replyPublicId: res.publicId,
          floor: res.floor,
          withdrawnAt: res.withdrawnAt,
        }
      );
    }
    return {
      publicId: res.publicId,
      floor: res.floor,
      status: res.status,
      withdrawnAt: res.withdrawnAt,
    };
  });
}

/**
 * 为 Topic 或 Reply 追加不可变 Append（最多 10 条、单条最多 2,000 字符，且不触发顶帖）。
 */
export async function createAppend(
  deps: DiscussionDeps,
  input: {
    targetType: "topic" | "reply";
    targetPublicId: string;
    actorAccountId: number;
    actorTrustLevel: number;
    bodyMarkdown: string;
  }
): Promise<PublicAppendItem> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const defaults = getValidatedV1Defaults();
  const bodyMarkdown = input.bodyMarkdown.trim();

  if (bodyMarkdown.length < 1 || bodyMarkdown.length > defaults.appendMaxLength) {
    throw new DiscussionError(
      "APPEND_LENGTH_EXCEEDED",
      400,
      `Append 内容长度需在 1 到 ${defaults.appendMaxLength} 字符之间`
    );
  }

  const rendered = renderSafeMarkdown(bodyMarkdown, {
    appOrigin: deps.appUrl,
    mediaOrigin: deps.mediaPublicBaseUrl,
  });

  if (input.actorTrustLevel <= 0 && !(deps.tl0AllowExternalLinks ?? false) && rendered.externalLinkCount > 0) {
    throw new DiscussionError(
      "TL0_EXTERNAL_LINK_RESTRICTED",
      403,
      "TL0 新手成员暂不允许在 Append 中发布外部链接"
    );
  }

  const enhancedHtml = await enhanceDiscussionRefsHtml(rendered.html, deps.db);

  return withPublicIdCollisionRetry(async (publicId) => {
    return deps.db.transaction(async (tx) => {
      let targetInternalId: number;
      let parentTopicPublicId: string;

      if (input.targetType === "topic") {
        const locked = await tx
          .select()
          .from(topics)
          .where(eq(topics.publicId, input.targetPublicId))
          .for("update")
          .limit(1);
        const topic = locked[0];
        if (!topic || topic.status !== "active") {
          throw new DiscussionError("TOPIC_NOT_FOUND", 404, "Topic 不存在或当前不可追加");
        }
        if (topic.authorPartyType === "merchant" && topic.merchantId) {
          const merchStatus = await getMerchantOperatingStatusById(deps.db, topic.merchantId);
          if (merchStatus !== "verified") {
            throw new DiscussionError(
              "MERCHANT_NOT_VERIFIED",
              409,
              "商家主体认证已失效，禁止继续以商家名义追加内容"
            );
          }
          try {
            await assertMerchantTradeAccess(deps.db, topic.merchantId, input.actorAccountId);
          } catch (err) {
            if (err instanceof MerchantError) {
              throw new DiscussionError(err.code, err.status, err.message);
            }
            throw err;
          }
        } else if (topic.authorAccountId !== input.actorAccountId) {
          throw new DiscussionError("FORBIDDEN", 403, "仅作者本人可以追加 Append");
        }
        if (topic.isLocked) {
          throw new DiscussionError("TOPIC_LOCKED", 403, "Topic 已被锁定，无法追加 Append");
        }
        targetInternalId = topic.id;
        parentTopicPublicId = topic.publicId;
      } else {
        const locked = await tx
          .select()
          .from(replies)
          .where(eq(replies.publicId, input.targetPublicId))
          .for("update")
          .limit(1);
        const reply = locked[0];
        if (!reply || reply.status !== "active") {
          throw new DiscussionError("REPLY_NOT_FOUND", 404, "回复不存在或当前不可追加");
        }
        if (reply.authorAccountId !== input.actorAccountId) {
          throw new DiscussionError("FORBIDDEN", 403, "仅作者本人可以追加 Append");
        }
        const parentTopics = await tx
          .select({ publicId: topics.publicId, status: topics.status, isLocked: topics.isLocked })
          .from(topics)
          .where(eq(topics.id, reply.topicId))
          .limit(1);
        const parent = parentTopics[0];
        if (!parent || parent.status !== "active") {
          throw new DiscussionError("TOPIC_NOT_FOUND", 404, "所属 Topic 当前不可追加");
        }
        if (parent.isLocked) {
          throw new DiscussionError("TOPIC_LOCKED", 403, "所属 Topic 已被锁定，无法追加 Append");
        }
        targetInternalId = reply.id;
        parentTopicPublicId = parent.publicId;
      }

      const existingAppends = await tx
        .select({ seq: appends.seq })
        .from(appends)
        .where(
          and(
            eq(appends.targetType, input.targetType),
            eq(appends.targetId, targetInternalId)
          )
        );

      if (existingAppends.length >= defaults.appendMaxCount) {
        throw new DiscussionError(
          "APPEND_LIMIT_REACHED",
          409,
          `每个对象最多支持追加 ${defaults.appendMaxCount} 条 Append`
        );
      }

      const maxSeq = existingAppends.reduce((max, item) => Math.max(max, item.seq), 0);
      const nextSeq = maxSeq + 1;

      const inserted = await tx
        .insert(appends)
        .values({
          publicId,
          targetType: input.targetType,
          targetId: targetInternalId,
          authorAccountId: input.actorAccountId,
          seq: nextSeq,
          bodyMarkdown,
          bodyHtml: enhancedHtml,
          createdAt: now,
        })
        .returning();

      const row = inserted[0]!;
      return {
        targetInternalId,
        parentTopicPublicId,
        append: {
          publicId: row.publicId,
          seq: row.seq,
          bodyMarkdown: row.bodyMarkdown,
          bodyHtml: row.bodyHtml,
          createdAt: row.createdAt.toISOString(),
        },
      };
    });
  }).then(async (res) => {
    if (input.targetType === "topic") {
      await syncTopicSearchIndex(deps.db, res.targetInternalId);
    } else {
      await syncReplySearchIndex(deps.db, res.targetInternalId);
    }
    await publishRealtimeEvent(
      publicTopicChannel(res.parentTopicPublicId),
      "topic.appended",
      "community",
      {
        topicPublicId: res.parentTopicPublicId,
        targetType: input.targetType,
        targetPublicId: input.targetPublicId,
        seq: res.append.seq,
      },
      deps.redis
    );
    return res.append;
  });
}

/**
 * 供个人数据导出 Worker 使用的本人发布讨论内容快照（不含第三方私密信息）。
 */
export async function listOwnDiscussionForPrivacyExport(
  db: Database,
  accountId: number
) {
  const [ownTopics, ownReplies, ownAppends] = await Promise.all([
    db
      .select({
        publicId: topics.publicId,
        title: topics.title,
        bodyMarkdown: topics.bodyMarkdown,
        topicType: topics.topicType,
        status: topics.status,
        createdAt: topics.createdAt,
      })
      .from(topics)
      .where(eq(topics.authorAccountId, accountId)),
    db
      .select({
        publicId: replies.publicId,
        floor: replies.floor,
        bodyMarkdown: replies.bodyMarkdown,
        status: replies.status,
        createdAt: replies.createdAt,
      })
      .from(replies)
      .where(eq(replies.authorAccountId, accountId)),
    db
      .select({
        publicId: appends.publicId,
        targetType: appends.targetType,
        seq: appends.seq,
        bodyMarkdown: appends.bodyMarkdown,
        createdAt: appends.createdAt,
      })
      .from(appends)
      .where(eq(appends.authorAccountId, accountId)),
  ]);

  return {
    topics: ownTopics.map((t) => ({ ...t, createdAt: t.createdAt.toISOString() })),
    replies: ownReplies.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    appends: ownAppends.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
  };
}
