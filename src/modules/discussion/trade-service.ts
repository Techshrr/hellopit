import { and, asc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { getPublicAuthorsByIds } from "@/modules/identity";
import {
  assertMerchantTradeAccess,
  getMerchantOperatingStatusById,
  MerchantError,
} from "@/modules/merchant";
import { listNodesByIds } from "@/modules/taxonomy";
import { systemClock } from "@/shared/clock";
import { getValidatedV1Defaults } from "@/shared/config/v1-defaults";
import type { Database } from "@/shared/db";
import { DiscussionError } from "./errors";
import { replies, topics, tradeDetails, tradeStatusHistory } from "./schema";
import { syncReplySearchIndex, syncTopicSearchIndex } from "./search-sync";
import {
  assertValidTradeTransition,
  resolveVisibleTradeContact,
  type ContactVisibility,
  type TradeKind,
  type TradeStatus,
  type VisibleTradeContactResult,
} from "./trade-state-machine";

export interface PublicTradeSummary {
  tradeKind: TradeKind;
  tradeStatus: TradeStatus;
  priceAmount: string | null;
  currency: string | null;
  isNegotiable: boolean;
}

export interface TradeStatusHistoryItem {
  actorPublicId: string | null;
  actorUsername: string | null;
  actorRole: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string;
  createdAt: string;
}

export interface PublicTradeDetail extends PublicTradeSummary {
  contact: VisibleTradeContactResult;
  statusHistory: TradeStatusHistoryItem[];
}

export interface TradeStatusTransitionResult {
  topicPublicId: string;
  fromStatus: TradeStatus;
  toStatus: TradeStatus;
  isLocked: boolean;
  updatedAt: string;
}

/**
 * 批量读取列表页所需的 Trade 元数据（绝不查询或返回 contactInfo）。
 */
export async function getTradeSummaryMapByTopicIds(
  db: Pick<Database, "select">,
  topicIds: number[]
): Promise<Map<number, PublicTradeSummary>> {
  const uniqueIds = Array.from(
    new Set(topicIds.filter((id) => Number.isInteger(id) && id > 0))
  );
  const result = new Map<number, PublicTradeSummary>();
  if (uniqueIds.length === 0) {
    return result;
  }

  const rows = await db
    .select({
      topicId: tradeDetails.topicId,
      tradeKind: tradeDetails.tradeKind,
      tradeStatus: tradeDetails.tradeStatus,
      priceAmount: tradeDetails.priceAmount,
      currency: tradeDetails.currency,
      isNegotiable: tradeDetails.isNegotiable,
    })
    .from(tradeDetails)
    .where(inArray(tradeDetails.topicId, uniqueIds));

  for (const row of rows) {
    result.set(row.topicId, {
      tradeKind: row.tradeKind as TradeKind,
      tradeStatus: row.tradeStatus as TradeStatus,
      priceAmount: row.priceAmount,
      currency: row.currency,
      isNegotiable: row.isNegotiable,
    });
  }
  return result;
}

/**
 * 加载详情页完整 Trade 信息（含状态留痕与按浏览者权限裁决后的联系方式）。
 */
export async function getTradeDetailForTopic(
  db: Database,
  topicId: number,
  viewer: { trustLevel: number } | null
): Promise<PublicTradeDetail | null> {
  const detailRows = await db
    .select()
    .from(tradeDetails)
    .where(eq(tradeDetails.topicId, topicId))
    .limit(1);

  const detail = detailRows[0];
  if (!detail) {
    return null;
  }

  const historyRows = await db
    .select()
    .from(tradeStatusHistory)
    .where(eq(tradeStatusHistory.topicId, topicId))
    .orderBy(asc(tradeStatusHistory.createdAt), asc(tradeStatusHistory.id));

  const actorIds = Array.from(
    new Set(
      historyRows
        .map((h) => h.actorAccountId)
        .filter((id): id is number => typeof id === "number" && id > 0)
    )
  );
  const authorMap =
    actorIds.length > 0 ? await getPublicAuthorsByIds(db, actorIds) : new Map();

  const visibility: ContactVisibility =
    detail.contactVisibility === "tl1" ? "tl1" : "member";

  return {
    tradeKind: detail.tradeKind as TradeKind,
    tradeStatus: detail.tradeStatus as TradeStatus,
    priceAmount: detail.priceAmount,
    currency: detail.currency,
    isNegotiable: detail.isNegotiable,
    contact: resolveVisibleTradeContact(detail.contactInfo, visibility, viewer),
    statusHistory: historyRows.map((h) => {
      const actor = h.actorAccountId ? authorMap.get(h.actorAccountId) : null;
      return {
        actorPublicId: actor?.publicId ?? null,
        actorUsername: actor?.username ?? null,
        actorRole: h.actorRole,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        reason: h.reason,
        createdAt: h.createdAt.toISOString(),
      };
    }),
  };
}

async function performTradeTransition(
  db: Database,
  input: {
    topicPublicId: string;
    actorAccountId: number | null;
    actorRole: "author" | "moderator" | "admin" | "system";
    targetStatus: TradeStatus;
    reason: string;
    requireAuthorMatch: boolean;
    now: Date;
  }
): Promise<TradeStatusTransitionResult> {
  const outcome = await db.transaction(async (tx) => {
    const tRows = await tx
      .select()
      .from(topics)
      .where(eq(topics.publicId, input.topicPublicId))
      .for("update")
      .limit(1);

    const topic = tRows[0];
    if (!topic || topic.status !== "active") {
      throw new DiscussionError("TOPIC_NOT_FOUND", 404, "Topic 不存在或当前不可操作");
    }
    if (topic.topicType !== "trade") {
      throw new DiscussionError("NOT_A_TRADE_TOPIC", 400, "该主题不是 Trade Topic");
    }
    if (input.requireAuthorMatch) {
      if (input.actorAccountId === null) {
        throw new DiscussionError("FORBIDDEN", 403, "缺少操作人身份");
      }
      if (topic.authorPartyType === "merchant" && topic.merchantId) {
        const merchStatus = await getMerchantOperatingStatusById(db, topic.merchantId);
        if (merchStatus !== "verified") {
          throw new DiscussionError(
            "MERCHANT_NOT_VERIFIED",
            409,
            "商家已失去有效认证状态（Expired / Withdrawn / Suspended），禁止继续代表商家切换或重开交易主题"
          );
        }
        try {
          await assertMerchantTradeAccess(db, topic.merchantId, input.actorAccountId);
        } catch (err) {
          if (err instanceof MerchantError) {
            throw new DiscussionError(err.code, err.status, err.message);
          }
          throw err;
        }
      } else if (topic.authorAccountId !== input.actorAccountId) {
        throw new DiscussionError("FORBIDDEN", 403, "仅作者本人可切换该交易状态");
      }
    }

    const dRows = await tx
      .select()
      .from(tradeDetails)
      .where(eq(tradeDetails.topicId, topic.id))
      .for("update")
      .limit(1);
    const detail = dRows[0];
    if (!detail) {
      throw new DiscussionError("TRADE_DETAIL_MISSING", 404, "缺少结构化交易元数据");
    }

    const fromStatus = detail.tradeStatus as TradeStatus;
    assertValidTradeTransition(fromStatus, input.targetStatus, input.actorRole);

    const nextLocked =
      input.targetStatus === "Disputed"
        ? true
        : fromStatus === "Disputed"
          ? false
          : topic.isLocked;

    await tx
      .update(tradeDetails)
      .set({
        tradeStatus: input.targetStatus,
        updatedAt: input.now,
      })
      .where(eq(tradeDetails.id, detail.id));

    if (nextLocked !== topic.isLocked) {
      // 争议冻结自动锁定/解除锁定回复，绝不改动 lastActiveAt
      await tx
        .update(topics)
        .set({
          isLocked: nextLocked,
          updatedAt: input.now,
        })
        .where(eq(topics.id, topic.id));
    }

    await tx.insert(tradeStatusHistory).values({
      topicId: topic.id,
      actorAccountId: input.actorAccountId,
      actorRole: input.actorRole,
      fromStatus,
      toStatus: input.targetStatus,
      reason: input.reason.trim(),
      createdAt: input.now,
    });

    return {
      topicId: topic.id,
      topicPublicId: topic.publicId,
      fromStatus,
      toStatus: input.targetStatus,
      isLocked: nextLocked,
      updatedAt: input.now.toISOString(),
    };
  });

  await syncTopicSearchIndex(db, outcome.topicId);
  return {
    topicPublicId: outcome.topicPublicId,
    fromStatus: outcome.fromStatus,
    toStatus: outcome.toStatus,
    isLocked: outcome.isLocked,
    updatedAt: outcome.updatedAt,
  };
}

/**
 * 作者自主切换交易状态或重激活（Disputed 期间严禁作者操作；均不触发顶帖）。
 */
export async function transitionTradeStatusByAuthor(
  db: Database,
  input: {
    topicPublicId: string;
    actorAccountId: number;
    targetStatus: TradeStatus;
    reason?: string;
    now?: Date;
  }
): Promise<TradeStatusTransitionResult> {
  return performTradeTransition(db, {
    topicPublicId: input.topicPublicId,
    actorAccountId: input.actorAccountId,
    actorRole: "author",
    targetStatus: input.targetStatus,
    reason: input.reason ?? `AUTHOR_${input.targetStatus.toUpperCase()}`,
    requireAuthorMatch: true,
    now: input.now ?? systemClock.now(),
  });
}

/**
 * 商家资格失效（Expired / Withdrawn / Suspended）时自动关闭其名下仍处于 Active 的公开 Trade Topic（V2-T11）：
 * 不物理删除原帖，不修改或影响既有正式交易记录，绝不触发顶帖。
 */
export async function closeActiveMerchantTradeTopics(
  db: Database,
  input: {
    merchantId: number;
    reason: string;
    now?: Date;
  }
): Promise<{ closedCount: number }> {
  const now = input.now ?? systemClock.now();
  const candidates = await db
    .select({
      topicId: topics.id,
      detailId: tradeDetails.id,
    })
    .from(topics)
    .innerJoin(tradeDetails, eq(tradeDetails.topicId, topics.id))
    .where(
      and(
        eq(topics.authorPartyType, "merchant"),
        eq(topics.merchantId, input.merchantId),
        eq(topics.topicType, "trade"),
        eq(topics.status, "active"),
        eq(tradeDetails.tradeStatus, "Active")
      )
    );

  let closedCount = 0;
  for (const row of candidates) {
    const flipped = await db.transaction(async (tx) => {
      const upd = await tx
        .update(tradeDetails)
        .set({ tradeStatus: "Closed", updatedAt: now })
        .where(
          and(
            eq(tradeDetails.id, row.detailId),
            eq(tradeDetails.tradeStatus, "Active")
          )
        )
        .returning({ id: tradeDetails.id });
      if (upd.length === 0) return false;

      await tx.insert(tradeStatusHistory).values({
        topicId: row.topicId,
        actorAccountId: null,
        actorRole: "system",
        fromStatus: "Active",
        toStatus: "Closed",
        reason: input.reason,
        createdAt: now,
      });
      return true;
    });

    if (flipped) {
      closedCount += 1;
      await syncTopicSearchIndex(db, row.topicId).catch(() => undefined);
    }
  }

  return { closedCount };
}

/**
 * 供 Moderation 治理模块调用的受控领域状态机契约（处理 Disputed 冻结与解除）。
 */
export async function transitionTradeStatusByGovernance(
  db: Database,
  input: {
    topicPublicId: string;
    actorAccountId: number;
    actorRole: "moderator" | "admin";
    targetStatus: TradeStatus;
    reason: string;
    now?: Date;
  }
): Promise<TradeStatusTransitionResult> {
  return performTradeTransition(db, {
    topicPublicId: input.topicPublicId,
    actorAccountId: input.actorAccountId,
    actorRole: input.actorRole,
    targetStatus: input.targetStatus,
    reason: input.reason,
    requireAuthorMatch: false,
    now: input.now ?? systemClock.now(),
  });
}

/**
 * 供 Moderation 节点移动调用的受控领域契约：
 * 普通 Topic 移入交易 Node 绝不自动变为 Trade Topic；Trade Topic 移动保留全部交易元数据。
 */
export async function moveTopicNodeSafely(
  db: Database,
  input: {
    topicPublicId: string;
    targetNodeId: number;
    now?: Date;
  }
): Promise<{
  topicId: number;
  topicPublicId: string;
  previousNodeId: number;
  targetNodeId: number;
  topicType: string;
}> {
  const now = input.now ?? systemClock.now();
  const targetNodes = await listNodesByIds(db, [input.targetNodeId]);
  if (targetNodes.length === 0) {
    throw new DiscussionError("NODE_NOT_FOUND", 404, "目标 Node 不存在或尚未启用");
  }

  const result = await db.transaction(async (tx) => {
    const tRows = await tx
      .select()
      .from(topics)
      .where(eq(topics.publicId, input.topicPublicId))
      .for("update")
      .limit(1);

    const topic = tRows[0];
    if (!topic || topic.status === "purged") {
      throw new DiscussionError("TOPIC_NOT_FOUND", 404, "Topic 不存在");
    }

    const previousNodeId = topic.nodeId;
    await tx
      .update(topics)
      .set({
        nodeId: input.targetNodeId,
        updatedAt: now,
      })
      .where(eq(topics.id, topic.id));

    const childReplies = await tx
      .select({ id: replies.id })
      .from(replies)
      .where(eq(replies.topicId, topic.id));

    return {
      topicId: topic.id,
      topicPublicId: topic.publicId,
      previousNodeId,
      targetNodeId: input.targetNodeId,
      topicType: topic.topicType,
      replyIds: childReplies.map((r) => r.id),
    };
  });

  await syncTopicSearchIndex(db, result.topicId);
  for (const replyId of result.replyIds) {
    await syncReplySearchIndex(db, replyId);
  }

  return {
    topicId: result.topicId,
    topicPublicId: result.topicPublicId,
    previousNodeId: result.previousNodeId,
    targetNodeId: result.targetNodeId,
    topicType: result.topicType,
  };
}

/**
 * 定时扫描超过可配置天数（默认 30 天）无新 Reply 且仍为 Active 的 Trade Topic，
 * 幂等流转为 Expired 并留痕，不触发顶帖，同步更新搜索投影状态。
 */
export async function expireInactiveTradeTopics(
  db: Database,
  options: { now?: Date; expireDays?: number; batchSize?: number } = {}
): Promise<{ scannedCount: number; expiredCount: number }> {
  const now = options.now ?? systemClock.now();
  const expireDays =
    options.expireDays ?? getValidatedV1Defaults().tradeAutoExpireDays;
  const cutoff = new Date(now.getTime() - expireDays * 24 * 3600 * 1000);
  const batchSize = Math.min(200, Math.max(10, options.batchSize ?? 100));

  let afterId = 0;
  let scannedCount = 0;
  let expiredCount = 0;

  while (true) {
    const candidates = await db
      .select({
        topicId: topics.id,
        createdAt: topics.createdAt,
      })
      .from(topics)
      .innerJoin(tradeDetails, eq(tradeDetails.topicId, topics.id))
      .where(
        and(
          gt(topics.id, afterId),
          eq(topics.topicType, "trade"),
          eq(topics.status, "active"),
          eq(tradeDetails.tradeStatus, "Active"),
          lte(topics.createdAt, cutoff)
        )
      )
      .orderBy(asc(topics.id))
      .limit(batchSize);

    if (candidates.length === 0) {
      break;
    }

    const candidateIds = candidates.map((c) => c.topicId);
    const replyStats = await db
      .select({
        topicId: replies.topicId,
        lastReplyAt: sql<Date>`MAX(${replies.createdAt})`,
      })
      .from(replies)
      .where(
        and(inArray(replies.topicId, candidateIds), eq(replies.status, "active"))
      )
      .groupBy(replies.topicId);

    const lastReplyMap = new Map<number, Date>();
    for (const r of replyStats) {
      if (r.lastReplyAt) {
        lastReplyMap.set(r.topicId, new Date(r.lastReplyAt));
      }
    }

    for (const candidate of candidates) {
      scannedCount += 1;
      const lastActivity = lastReplyMap.get(candidate.topicId) ?? candidate.createdAt;
      if (lastActivity > cutoff) {
        continue;
      }

      const transitioned = await db.transaction(async (tx) => {
        const updated = await tx
          .update(tradeDetails)
          .set({
            tradeStatus: "Expired",
            updatedAt: now,
          })
          .where(
            and(
              eq(tradeDetails.topicId, candidate.topicId),
              eq(tradeDetails.tradeStatus, "Active")
            )
          )
          .returning({ topicId: tradeDetails.topicId });

        if (updated.length === 0) {
          return false;
        }

        await tx.insert(tradeStatusHistory).values({
          topicId: candidate.topicId,
          actorAccountId: null,
          actorRole: "system",
          fromStatus: "Active",
          toStatus: "Expired",
          reason: "AUTO_EXPIRED_INACTIVE",
          createdAt: now,
        });
        return true;
      });

      if (transitioned) {
        expiredCount += 1;
        await syncTopicSearchIndex(db, candidate.topicId);
      }
    }

    afterId = candidates[candidates.length - 1]!.topicId;
    if (candidates.length < batchSize) {
      break;
    }
  }

  return { scannedCount, expiredCount };
}
