import { and, desc, eq, gte, inArray, isNull, lte, ne } from "drizzle-orm";
import type Redis from "ioredis";
import { getMerchantSelfTradeCheckContext } from "@/modules/merchant";
import { systemClock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import { MarketplaceError } from "./errors";
import { publishTradeRealtimeEvent } from "./realtime-helper";
import { merchantReputationStats, tradeReviews, tradeTransactions } from "./schema";
import {
  assertActorAuthorizedForParty,
  isSameTradeParty,
  partyKey,
  resolvePartyNotificationAccountIds,
  resolveTradePartyDisplayMap,
  type TradePartyDisplay,
  type TradePartyRef,
} from "./self-trade-guard";
import {
  enqueueTransactionEmails,
  getTxAppUrl,
  resolveActorSideInTransaction,
  rethrowTxError,
  type TransactionDeps,
} from "./transaction-service";

export const TRADE_REVIEW_PUBLISH_JOB_NAME = "marketplace.publish_expired_reviews" as const;

export const TRADE_REVIEW_SENTIMENTS = ["positive", "neutral", "negative"] as const;
export type TradeReviewSentiment = (typeof TRADE_REVIEW_SENTIMENTS)[number];

export const TRADE_REVIEW_DISCLAIMER =
  "评价与商家信誉均属于交易参与方的个人体验，不代表 HelloPit 对商品、服务、付款或实际履约作出核验或担保；商家信誉与社区信任等级、社区积分及商家主体核验状态完全独立。";

export interface ReviewDeps extends TransactionDeps {
  redis?: Redis;
  reviewWindowDays?: number;
  repeatWindowDays?: number;
}

export interface TradeReviewPublicView {
  publicId: string;
  transactionPublicId: string;
  reviewerParty: TradePartyDisplay;
  revieweeParty: TradePartyDisplay;
  sentiment: TradeReviewSentiment;
  comment: string;
  visibilityStatus: "blind_pending" | "published" | "moderation_hidden" | "purged";
  blindRevealDeadline: string;
  publishedAt: string | null;
  weightFactor: string;
  replyBody: string | null;
  repliedAt: string | null;
  isOwnReview: boolean;
  canReply: boolean;
  createdAt: string;
}

export interface TransactionReviewPanelView {
  transactionPublicId: string;
  transactionStatus: string;
  reviewWindowOpen: boolean;
  reviewDeadline: string | null;
  canSubmitReview: boolean;
  myReview: TradeReviewPublicView | null;
  counterpartyReview: TradeReviewPublicView | null;
  counterpartyBlindPending: boolean;
  disclaimerText: string;
}

export interface MerchantReputationSummaryView {
  merchantId: number;
  totalPublishedCount: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  weightedPositiveScore: string;
  weightedTotalScore: string;
  positiveRatePercent: string;
  reputationBadgeLevel: string;
  disclaimerText: string;
  updatedAt: string | null;
}

function getReviewWindowDays(deps: ReviewDeps): number {
  return deps.reviewWindowDays ?? getEnv().TRADE_REVIEW_WINDOW_DAYS;
}

function getRepeatWindowDays(deps: ReviewDeps): number {
  return deps.repeatWindowDays ?? getEnv().TRADE_REVIEW_REPEAT_WINDOW_DAYS;
}

function computeAntiBrushWeight(priorRecentCount: number): string {
  if (priorRecentCount <= 0) return "1.00";
  if (priorRecentCount === 1) return "0.25";
  return "0.05";
}

function resolveBadgeLevel(totalPublishedCount: number, positiveRatePercent: number, weightedTotalScore: number): string {
  if (totalPublishedCount < 3) return "insufficient";
  if (positiveRatePercent >= 90 && weightedTotalScore >= 3) return "established";
  return "normal";
}

type DbLike = Pick<Database, "select" | "insert" | "update">;

export async function recomputeMerchantReputationStatsInTx(
  tx: DbLike,
  merchantId: number,
  now: Date
): Promise<void> {
  const published = await tx
    .select({
      sentiment: tradeReviews.sentiment,
      weightFactor: tradeReviews.weightFactor,
    })
    .from(tradeReviews)
    .where(
      and(
        eq(tradeReviews.revieweePartyType, "merchant"),
        eq(tradeReviews.revieweePartyId, merchantId),
        eq(tradeReviews.visibilityStatus, "published")
      )
    );

  let positiveCount = 0;
  let neutralCount = 0;
  let negativeCount = 0;
  let weightedPos = 0;
  let weightedTotal = 0;

  for (const r of published) {
    const w = Math.max(0, Number(r.weightFactor) || 0);
    weightedTotal += w;
    if (r.sentiment === "positive") {
      positiveCount += 1;
      weightedPos += w;
    } else if (r.sentiment === "neutral") {
      neutralCount += 1;
    } else if (r.sentiment === "negative") {
      negativeCount += 1;
    }
  }

  const totalPublishedCount = published.length;
  const rate = weightedTotal > 0 ? (weightedPos / weightedTotal) * 100 : 0;
  const badge = resolveBadgeLevel(totalPublishedCount, rate, weightedTotal);

  await tx
    .insert(merchantReputationStats)
    .values({
      merchantId,
      totalPublishedCount,
      positiveCount,
      neutralCount,
      negativeCount,
      weightedPositiveScore: weightedPos.toFixed(2),
      weightedTotalScore: weightedTotal.toFixed(2),
      positiveRatePercent: rate.toFixed(2),
      reputationBadgeLevel: badge,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: merchantReputationStats.merchantId,
      set: {
        totalPublishedCount,
        positiveCount,
        neutralCount,
        negativeCount,
        weightedPositiveScore: weightedPos.toFixed(2),
        weightedTotalScore: weightedTotal.toFixed(2),
        positiveRatePercent: rate.toFixed(2),
        reputationBadgeLevel: badge,
        updatedAt: now,
      },
    });
}

async function mapReviewsToView(
  db: Database,
  rows: Array<typeof tradeReviews.$inferSelect & { txPublicId: string }>,
  viewerParty: TradePartyRef | null,
  viewerSuspended: boolean
): Promise<TradeReviewPublicView[]> {
  if (rows.length === 0) return [];
  const parties: TradePartyRef[] = [];
  for (const r of rows) {
    parties.push(
      { partyType: r.reviewerPartyType as "member" | "merchant", partyId: r.reviewerPartyId },
      { partyType: r.revieweePartyType as "member" | "merchant", partyId: r.revieweePartyId }
    );
  }
  const partyMap = await resolveTradePartyDisplayMap(db, parties);
  const fallback = (pt: "member" | "merchant", id: number): TradePartyDisplay => ({
    partyType: pt,
    partyId: id,
    publicId: "",
    displayName: `${pt}#${id}`,
    slug: null,
  });

  return rows.map((r) => {
    const revParty: TradePartyRef = {
      partyType: r.reviewerPartyType as "member" | "merchant",
      partyId: r.reviewerPartyId,
    };
    const rveParty: TradePartyRef = {
      partyType: r.revieweePartyType as "member" | "merchant",
      partyId: r.revieweePartyId,
    };
    const isOwn = viewerParty ? isSameTradeParty(revParty, viewerParty) : false;
    const isReviewee = viewerParty ? isSameTradeParty(rveParty, viewerParty) : false;
    return {
      publicId: r.publicId,
      transactionPublicId: r.txPublicId,
      reviewerParty: partyMap.get(partyKey(revParty)) ?? fallback(revParty.partyType, revParty.partyId),
      revieweeParty: partyMap.get(partyKey(rveParty)) ?? fallback(rveParty.partyType, rveParty.partyId),
      sentiment: r.sentiment as TradeReviewSentiment,
      comment: r.comment,
      visibilityStatus: r.visibilityStatus as TradeReviewPublicView["visibilityStatus"],
      blindRevealDeadline: r.blindRevealDeadline.toISOString(),
      publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
      weightFactor: r.weightFactor,
      replyBody: r.replyBody,
      repliedAt: r.repliedAt ? r.repliedAt.toISOString() : null,
      isOwnReview: isOwn,
      canReply:
        isReviewee &&
        !viewerSuspended &&
        r.visibilityStatus === "published" &&
        r.repliedAt === null,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

/**
 * 在 Completed 交易的评价窗口内提交双盲双向评价（按 Trade Party 归属）：
 * - 非 Completed 状态禁止评价（409 REVIEW_REQUIRES_COMPLETED_TRANSACTION）；
 * - 禁止 Editor 与被暂停商家参与方提交评价；
 * - 第一方提交后进入 blind_pending（对方与公众均不可见）；
 * - 第二方提交时同一事务同步将双方评价转为 published，重算 Merchant Reputation 并发送 #44 邮件。
 */
export async function submitTradeReview(
  deps: ReviewDeps,
  input: {
    transactionPublicId: string;
    actorAccountId: number;
    sentiment: TradeReviewSentiment;
    comment: string;
  }
): Promise<TransactionReviewPanelView> {
  if (!TRADE_REVIEW_SENTIMENTS.includes(input.sentiment)) {
    throw new MarketplaceError("INVALID_REVIEW_SENTIMENT", 400, "评价倾向必须为 positive、neutral 或 negative");
  }
  const cleanComment = input.comment.trim();
  if (cleanComment.length < 2 || cleanComment.length > 1000) {
    throw new MarketplaceError("INVALID_REVIEW_COMMENT", 400, "评价正文需在 2 到 1000 字符之间");
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getTxAppUrl(deps);
  const reviewWindowDays = getReviewWindowDays(deps);
  const repeatWindowDays = getRepeatWindowDays(deps);

  try {
    let txParties: [TradePartyRef, TradePartyRef] | null = null;
    await deps.db.transaction(async (tx) => {
      const lockedTxs = await tx
        .select()
        .from(tradeTransactions)
        .where(eq(tradeTransactions.publicId, input.transactionPublicId.trim()))
        .for("update")
        .limit(1);
      const row = lockedTxs[0];
      if (!row) {
        throw new MarketplaceError("TRANSACTION_NOT_FOUND", 404, "对应交易记录不存在");
      }

      txParties = [
        { partyType: row.buyerPartyType as "member" | "merchant", partyId: row.buyerPartyId },
        { partyType: row.sellerPartyType as "member" | "merchant", partyId: row.sellerPartyId },
      ];

      if (row.status !== "Completed" || !row.completedAt) {
        throw new MarketplaceError(
          "REVIEW_REQUIRES_COMPLETED_TRANSACTION",
          409,
          "只有双方明确确认进入 Completed 状态的交易才允许评价"
        );
      }

      const deadline = new Date(row.completedAt.getTime() + reviewWindowDays * 24 * 60 * 60 * 1000);
      if (now.getTime() > deadline.getTime()) {
        throw new MarketplaceError(
          "REVIEW_WINDOW_EXPIRED",
          409,
          `评价窗口期（交易完成后 ${reviewWindowDays} 天）已届满`
        );
      }

      const sideInfo = await resolveActorSideInTransaction(deps.db, row, input.actorAccountId, {
        blockSuspendedMerchant: true,
      });

      const existingOwn = await tx
        .select({ id: tradeReviews.id })
        .from(tradeReviews)
        .where(
          and(
            eq(tradeReviews.transactionId, row.id),
            eq(tradeReviews.reviewerPartyType, sideInfo.party.partyType),
            eq(tradeReviews.reviewerPartyId, sideInfo.party.partyId)
          )
        )
        .limit(1);
      if (existingOwn.length > 0) {
        throw new MarketplaceError(
          "REVIEW_ALREADY_SUBMITTED",
          409,
          "您所在的交易主体已对该笔交易提交过评价，评价提交后不可修改或删除"
        );
      }

      const repeatCutoff = new Date(now.getTime() - repeatWindowDays * 24 * 60 * 60 * 1000);
      const recentPairReviews = await tx
        .select({ id: tradeReviews.id })
        .from(tradeReviews)
        .where(
          and(
            eq(tradeReviews.reviewerPartyType, sideInfo.party.partyType),
            eq(tradeReviews.reviewerPartyId, sideInfo.party.partyId),
            eq(tradeReviews.revieweePartyType, sideInfo.counterparty.partyType),
            eq(tradeReviews.revieweePartyId, sideInfo.counterparty.partyId),
            gte(tradeReviews.createdAt, repeatCutoff),
            inArray(tradeReviews.visibilityStatus, ["blind_pending", "published"])
          )
        );
      const weightFactor = computeAntiBrushWeight(recentPairReviews.length);

      // 检查同一笔交易下对方是否已经处于 blind_pending
      const counterpartyPendingRows = await tx
        .select()
        .from(tradeReviews)
        .where(
          and(
            eq(tradeReviews.transactionId, row.id),
            eq(tradeReviews.reviewerPartyType, sideInfo.counterparty.partyType),
            eq(tradeReviews.reviewerPartyId, sideInfo.counterparty.partyId)
          )
        )
        .for("update")
        .limit(1);
      const counterpartyReview = counterpartyPendingRows[0];
      const shouldRevealNow = Boolean(counterpartyReview);

      try {
        await withPublicIdCollisionRetry(async (revPublicId) => {
          await tx.insert(tradeReviews).values({
            publicId: revPublicId,
            transactionId: row.id,
            reviewerPartyType: sideInfo.party.partyType,
            reviewerPartyId: sideInfo.party.partyId,
            reviewerActorAccountId: input.actorAccountId,
            revieweePartyType: sideInfo.counterparty.partyType,
            revieweePartyId: sideInfo.counterparty.partyId,
            sentiment: input.sentiment,
            comment: cleanComment,
            visibilityStatus: shouldRevealNow ? "published" : "blind_pending",
            blindRevealDeadline: deadline,
            publishedAt: shouldRevealNow ? now : null,
            weightFactor,
            createdAt: now,
            updatedAt: now,
          });
        });
      } catch (err) {
        const pgErr = err as { code?: string };
        if (pgErr?.code === "23505") {
          throw new MarketplaceError(
            "REVIEW_ALREADY_SUBMITTED",
            409,
            "您所在的交易主体已对该笔交易提交过评价"
          );
        }
        throw err;
      }

      if (shouldRevealNow && counterpartyReview) {
        if (counterpartyReview.visibilityStatus === "blind_pending") {
          await tx
            .update(tradeReviews)
            .set({
              visibilityStatus: "published",
              publishedAt: now,
              updatedAt: now,
            })
            .where(
              and(
                eq(tradeReviews.id, counterpartyReview.id),
                eq(tradeReviews.visibilityStatus, "blind_pending")
              )
            );
        }

        if (sideInfo.party.partyType === "merchant") {
          await recomputeMerchantReputationStatsInTx(tx, sideInfo.party.partyId, now);
        }
        if (sideInfo.counterparty.partyType === "merchant") {
          await recomputeMerchantReputationStatsInTx(tx, sideInfo.counterparty.partyId, now);
        }

        const [myRecipients, cpRecipients] = await Promise.all([
          resolvePartyNotificationAccountIds(deps.db, sideInfo.party),
          resolvePartyNotificationAccountIds(deps.db, sideInfo.counterparty),
        ]);
        const reviewUrl = `${appUrl}/transactions/${encodeURIComponent(row.publicId)}`;

        await enqueueTransactionEmails(tx, deps.db, clock, {
          eventType: "marketplace.review.published_or_replied.v1",
          idempotencyPrefix: `tx_reviews_mutual_pub:${row.id}`,
          recipientAccountIds: [
            ...myRecipients,
            ...cpRecipients,
            input.actorAccountId,
            counterpartyReview.reviewerActorAccountId,
          ],
          variablesBuilder: () => ({
            transactionPublicId: row.publicId,
            reviewUrl,
          }),
        });
      }
    });

    const panel = await getTransactionReviewsForParticipant(deps, input.transactionPublicId, input.actorAccountId);
    if (txParties) {
      await publishTradeRealtimeEvent(
        txParties,
        "trade.review_updated",
        {
          action: "submitted",
          transactionPublicId: input.transactionPublicId,
        },
        deps.redis
      );
    }
    return panel;
  } catch (err) {
    rethrowTxError(err);
  }
}

/**
 * 评价定时公开 Worker：将过窗（blindRevealDeadline <= now）的盲态评价幂等公开并聚合 Merchant Reputation + 发 #44 邮件。
 */
export async function publishExpiredDoubleBlindReviews(
  deps: Pick<ReviewDeps, "db" | "clock" | "appUrl">,
  options: { batchSize?: number } = {}
): Promise<{ scannedCount: number; publishedCount: number }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getTxAppUrl(deps);
  const batchSize = Math.min(200, Math.max(1, options.batchSize ?? 50));

  const candidates = await deps.db
    .select({
      id: tradeReviews.id,
      transactionId: tradeReviews.transactionId,
    })
    .from(tradeReviews)
    .where(
      and(
        eq(tradeReviews.visibilityStatus, "blind_pending"),
        lte(tradeReviews.blindRevealDeadline, now)
      )
    )
    .limit(batchSize);

  let scannedCount = 0;
  let publishedCount = 0;

  for (const cand of candidates) {
    scannedCount += 1;
    const processed = await deps.db.transaction(async (tx) => {
      const locked = await tx
        .select()
        .from(tradeReviews)
        .where(eq(tradeReviews.id, cand.id))
        .for("update", { skipLocked: true })
        .limit(1);
      const rev = locked[0];
      if (!rev || rev.visibilityStatus !== "blind_pending" || rev.blindRevealDeadline.getTime() > now.getTime()) {
        return false;
      }

      const upd = await tx
        .update(tradeReviews)
        .set({
          visibilityStatus: "published",
          publishedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(tradeReviews.id, rev.id),
            eq(tradeReviews.visibilityStatus, "blind_pending")
          )
        )
        .returning({ id: tradeReviews.id });
      if (upd.length === 0) return false;

      if (rev.revieweePartyType === "merchant") {
        await recomputeMerchantReputationStatsInTx(tx, rev.revieweePartyId, now);
      }

      const txRows = await tx
        .select({ publicId: tradeTransactions.publicId })
        .from(tradeTransactions)
        .where(eq(tradeTransactions.id, rev.transactionId))
        .limit(1);
      const txPublicId = txRows[0]?.publicId ?? "";
      if (txPublicId) {
        const [revRecipients, rveRecipients] = await Promise.all([
          resolvePartyNotificationAccountIds(deps.db, {
            partyType: rev.reviewerPartyType as "member" | "merchant",
            partyId: rev.reviewerPartyId,
          }),
          resolvePartyNotificationAccountIds(deps.db, {
            partyType: rev.revieweePartyType as "member" | "merchant",
            partyId: rev.revieweePartyId,
          }),
        ]);
        const reviewUrl = `${appUrl}/transactions/${encodeURIComponent(txPublicId)}`;

        await enqueueTransactionEmails(tx, deps.db, clock, {
          eventType: "marketplace.review.published_or_replied.v1",
          idempotencyPrefix: `tx_review_win_pub:${rev.id}`,
          recipientAccountIds: [
            ...revRecipients,
            ...rveRecipients,
            rev.reviewerActorAccountId,
          ],
          variablesBuilder: () => ({
            transactionPublicId: txPublicId,
            reviewUrl,
          }),
        });
      }

      return txPublicId
        ? {
            txPublicId,
            reviewerParty: {
              partyType: rev.reviewerPartyType as "member" | "merchant",
              partyId: rev.reviewerPartyId,
            },
            revieweeParty: {
              partyType: rev.revieweePartyType as "member" | "merchant",
              partyId: rev.revieweePartyId,
            },
          }
        : null;
    });

    if (processed) {
      publishedCount += 1;
      await publishTradeRealtimeEvent(
        [processed.reviewerParty, processed.revieweeParty],
        "trade.review_updated",
        {
          action: "published",
          transactionPublicId: processed.txPublicId,
        }
      );
    }
  }

  return { scannedCount, publishedCount };
}

/**
 * 被评价方对已公开（published）评价追加最多 1 次公开回复（不可改删）。
 */
export async function replyToTradeReview(
  deps: ReviewDeps,
  input: {
    reviewPublicId: string;
    actorAccountId: number;
    replyBody: string;
  }
): Promise<TradeReviewPublicView> {
  const cleanReply = input.replyBody.trim();
  if (cleanReply.length < 2 || cleanReply.length > 500) {
    throw new MarketplaceError("INVALID_REVIEW_REPLY", 400, "评价回复需在 2 到 500 字符之间");
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getTxAppUrl(deps);

  try {
    let txPublicId = "";
    let revieweeParty!: TradePartyRef;
    let reviewerPartyRef: TradePartyRef | null = null;

    await deps.db.transaction(async (tx) => {
      const locked = await tx
        .select()
        .from(tradeReviews)
        .where(eq(tradeReviews.publicId, input.reviewPublicId.trim()))
        .for("update")
        .limit(1);
      const rev = locked[0];
      if (!rev) {
        throw new MarketplaceError("REVIEW_NOT_FOUND", 404, "对应交易评价不存在");
      }

      if (rev.visibilityStatus !== "published") {
        throw new MarketplaceError(
          "REVIEW_NOT_PUBLISHED_YET",
          409,
          "双盲等待中或已隐藏的评价不允许追加回复"
        );
      }

      if (rev.repliedAt !== null) {
        throw new MarketplaceError(
          "REVIEW_REPLY_ALREADY_EXISTS",
          409,
          "每条评价仅允许被评方追加一次公开回复"
        );
      }

      revieweeParty = {
        partyType: rev.revieweePartyType as "member" | "merchant",
        partyId: rev.revieweePartyId,
      };
      if (revieweeParty.partyType === "merchant") {
        const ctx = await getMerchantSelfTradeCheckContext(deps.db, revieweeParty.partyId);
        if (ctx?.operatingStatus === "suspended") {
          throw new MarketplaceError(
            "MERCHANT_SUSPENDED",
            403,
            "暂停中的商家无法发布新的评价回复"
          );
        }
      }

      await assertActorAuthorizedForParty(deps.db, revieweeParty, input.actorAccountId);

      const updated = await tx
        .update(tradeReviews)
        .set({
          replyBody: cleanReply,
          replyActorAccountId: input.actorAccountId,
          repliedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(tradeReviews.id, rev.id),
            eq(tradeReviews.visibilityStatus, "published"),
            isNull(tradeReviews.repliedAt)
          )
        )
        .returning({ id: tradeReviews.id });
      if (updated.length === 0) {
        throw new MarketplaceError("REVIEW_REPLY_ALREADY_EXISTS", 409, "评价已回复或状态变化");
      }

      const txRows = await tx
        .select({ publicId: tradeTransactions.publicId })
        .from(tradeTransactions)
        .where(eq(tradeTransactions.id, rev.transactionId))
        .limit(1);
      txPublicId = txRows[0]?.publicId ?? "";

      const reviewerParty: TradePartyRef = {
        partyType: rev.reviewerPartyType as "member" | "merchant",
        partyId: rev.reviewerPartyId,
      };
      reviewerPartyRef = reviewerParty;
      const reviewerRecipients = await resolvePartyNotificationAccountIds(deps.db, reviewerParty);
      if (txPublicId) {
        await enqueueTransactionEmails(tx, deps.db, clock, {
          eventType: "marketplace.review.published_or_replied.v1",
          idempotencyPrefix: `tx_review_replied:${rev.id}`,
          recipientAccountIds: [...reviewerRecipients, rev.reviewerActorAccountId],
          variablesBuilder: () => ({
            transactionPublicId: txPublicId,
            reviewUrl: `${appUrl}/transactions/${encodeURIComponent(txPublicId)}`,
          }),
        });
      }
    });

    const rows = await deps.db
      .select()
      .from(tradeReviews)
      .where(eq(tradeReviews.publicId, input.reviewPublicId.trim()))
      .limit(1);
    const mapped = await mapReviewsToView(
      deps.db,
      rows.map((r) => ({ ...r, txPublicId })),
      revieweeParty,
      false
    );
    if (txPublicId && reviewerPartyRef) {
      await publishTradeRealtimeEvent(
        [revieweeParty, reviewerPartyRef],
        "trade.review_updated",
        {
          action: "replied",
          transactionPublicId: txPublicId,
          reviewPublicId: input.reviewPublicId.trim(),
        },
        deps.redis
      );
    }
    return mapped[0]!;
  } catch (err) {
    rethrowTxError(err);
  }
}

/**
 * 供 Moderation 治理隐藏违规评价并立即重算商家独立信誉（不修改交易状态）。
 */
export async function hideTradeReviewByModeration(
  db: Database,
  input: {
    reviewPublicId: string;
    reason: string;
    now?: Date;
  }
): Promise<{
  reviewPublicId: string;
  previousVisibility: string;
  merchantId: number | null;
}> {
  const now = input.now ?? systemClock.now();
  const cleanReason = input.reason.trim();
  if (!cleanReason) {
    throw new MarketplaceError("INVALID_REASON", 400, "隐藏违规评价必须填写理由");
  }

  return db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(tradeReviews)
      .where(eq(tradeReviews.publicId, input.reviewPublicId.trim()))
      .for("update")
      .limit(1);
    const rev = locked[0];
    if (!rev || rev.visibilityStatus === "purged") {
      throw new MarketplaceError("REVIEW_NOT_FOUND", 404, "对应交易评价不存在");
    }

    const prev = rev.visibilityStatus;
    if (prev !== "moderation_hidden") {
      await tx
        .update(tradeReviews)
        .set({
          visibilityStatus: "moderation_hidden",
          moderatedReason: cleanReason,
          moderatedAt: now,
          updatedAt: now,
        })
        .where(eq(tradeReviews.id, rev.id));
    }

    const merchantId = rev.revieweePartyType === "merchant" ? rev.revieweePartyId : null;
    if (merchantId !== null) {
      await recomputeMerchantReputationStatsInTx(tx, merchantId, now);
    }

    return {
      reviewPublicId: rev.publicId,
      previousVisibility: prev,
      merchantId,
    };
  });
}

/**
 * 查询某笔交易的双盲评价工作台状态（仅参与方及授权交易成员可访问，严格屏蔽未公开的对方 blind_pending 评价）。
 */
export async function getTransactionReviewsForParticipant(
  deps: Pick<ReviewDeps, "db" | "clock" | "reviewWindowDays">,
  transactionPublicId: string,
  viewerAccountId: number
): Promise<TransactionReviewPanelView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const reviewWindowDays = getReviewWindowDays(deps);

  const txRows = await deps.db
    .select()
    .from(tradeTransactions)
    .where(eq(tradeTransactions.publicId, transactionPublicId.trim()))
    .limit(1);
  const row = txRows[0];
  if (!row) {
    throw new MarketplaceError("TRANSACTION_NOT_FOUND", 404, "对应交易记录不存在");
  }

  const sideInfo = await resolveActorSideInTransaction(deps.db, row, viewerAccountId, {
    blockSuspendedMerchant: false,
  });

  let viewerSuspended = false;
  if (sideInfo.party.partyType === "merchant") {
    const ctx = await getMerchantSelfTradeCheckContext(deps.db, sideInfo.party.partyId);
    viewerSuspended = ctx?.operatingStatus === "suspended";
  }

  const deadline = row.completedAt
    ? new Date(row.completedAt.getTime() + reviewWindowDays * 24 * 60 * 60 * 1000)
    : null;
  const reviewWindowOpen = Boolean(
    row.status === "Completed" && deadline && now.getTime() <= deadline.getTime()
  );

  const rawReviews = await deps.db
    .select()
    .from(tradeReviews)
    .where(
      and(
        eq(tradeReviews.transactionId, row.id),
        ne(tradeReviews.visibilityStatus, "purged")
      )
    );

  const ownRow = rawReviews.find((r) =>
    isSameTradeParty(
      { partyType: r.reviewerPartyType as "member" | "merchant", partyId: r.reviewerPartyId },
      sideInfo.party
    )
  );
  const cpRow = rawReviews.find((r) =>
    isSameTradeParty(
      { partyType: r.reviewerPartyType as "member" | "merchant", partyId: r.reviewerPartyId },
      sideInfo.counterparty
    )
  );

  const visibleRowsToMap: Array<typeof tradeReviews.$inferSelect & { txPublicId: string }> = [];
  if (ownRow) visibleRowsToMap.push({ ...ownRow, txPublicId: row.publicId });
  // 严守双盲纪律：对方评价仅在 published 时返回；blind_pending / moderation_hidden 均绝对不向对方泄漏情感与正文
  const counterpartyBlindPending = Boolean(cpRow && cpRow.visibilityStatus === "blind_pending");
  if (cpRow && cpRow.visibilityStatus === "published") {
    visibleRowsToMap.push({ ...cpRow, txPublicId: row.publicId });
  }

  const mapped = await mapReviewsToView(deps.db, visibleRowsToMap, sideInfo.party, viewerSuspended);
  const myReview = ownRow ? (mapped.find((m) => m.publicId === ownRow.publicId) ?? null) : null;
  const counterpartyReview =
    cpRow && cpRow.visibilityStatus === "published"
      ? (mapped.find((m) => m.publicId === cpRow.publicId) ?? null)
      : null;

  return {
    transactionPublicId: row.publicId,
    transactionStatus: row.status,
    reviewWindowOpen,
    reviewDeadline: deadline ? deadline.toISOString() : null,
    canSubmitReview: Boolean(reviewWindowOpen && !ownRow && !viewerSuspended),
    myReview,
    counterpartyReview,
    counterpartyBlindPending,
    disclaimerText: TRADE_REVIEW_DISCLAIMER,
  };
}

export async function getMerchantReputationPublicSummary(
  db: Database,
  merchantId: number
): Promise<MerchantReputationSummaryView> {
  const rows = await db
    .select()
    .from(merchantReputationStats)
    .where(eq(merchantReputationStats.merchantId, merchantId))
    .limit(1);
  const row = rows[0];
  if (!row) {
    return {
      merchantId,
      totalPublishedCount: 0,
      positiveCount: 0,
      neutralCount: 0,
      negativeCount: 0,
      weightedPositiveScore: "0.00",
      weightedTotalScore: "0.00",
      positiveRatePercent: "0.00",
      reputationBadgeLevel: "insufficient",
      disclaimerText: TRADE_REVIEW_DISCLAIMER,
      updatedAt: null,
    };
  }
  return {
    merchantId: row.merchantId,
    totalPublishedCount: row.totalPublishedCount,
    positiveCount: row.positiveCount,
    neutralCount: row.neutralCount,
    negativeCount: row.negativeCount,
    weightedPositiveScore: row.weightedPositiveScore,
    weightedTotalScore: row.weightedTotalScore,
    positiveRatePercent: row.positiveRatePercent,
    reputationBadgeLevel: row.reputationBadgeLevel,
    disclaimerText: TRADE_REVIEW_DISCLAIMER,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listMerchantPublicReviews(
  db: Database,
  merchantId: number,
  limit = 20
): Promise<TradeReviewPublicView[]> {
  const safeLimit = Math.min(50, Math.max(1, limit));
  const rows = await db
    .select({
      review: tradeReviews,
      txPublicId: tradeTransactions.publicId,
    })
    .from(tradeReviews)
    .innerJoin(tradeTransactions, eq(tradeReviews.transactionId, tradeTransactions.id))
    .where(
      and(
        eq(tradeReviews.revieweePartyType, "merchant"),
        eq(tradeReviews.revieweePartyId, merchantId),
        eq(tradeReviews.visibilityStatus, "published")
      )
    )
    .orderBy(desc(tradeReviews.publishedAt), desc(tradeReviews.id))
    .limit(safeLimit);

  return mapReviewsToView(
    db,
    rows.map((r) => ({ ...r.review, txPublicId: r.txPublicId })),
    null,
    false
  );
}

/**
 * 供 Admin 后台统一治理列表使用：仅列出已公开或已隐藏的评价记录，严格禁止透出 blind_pending 盲态内容。
 */
export async function adminListGovernanceTradeReviews(
  db: Database,
  limit = 30
): Promise<TradeReviewPublicView[]> {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const rows = await db
    .select({
      review: tradeReviews,
      txPublicId: tradeTransactions.publicId,
    })
    .from(tradeReviews)
    .innerJoin(tradeTransactions, eq(tradeReviews.transactionId, tradeTransactions.id))
    .where(inArray(tradeReviews.visibilityStatus, ["published", "moderation_hidden"]))
    .orderBy(desc(tradeReviews.updatedAt), desc(tradeReviews.id))
    .limit(safeLimit);

  return mapReviewsToView(
    db,
    rows.map((r) => ({ ...r.review, txPublicId: r.txPublicId })),
    null,
    false
  );
}
