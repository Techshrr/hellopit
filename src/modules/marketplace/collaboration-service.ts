import { and, eq, inArray, lte, or } from "drizzle-orm";
import type Redis from "ioredis";
import { getMerchantSelfTradeCheckContext } from "@/modules/merchant";
import { systemClock } from "@/shared/clock";
import { getEnv } from "@/shared/env";
import { formatDateTimeInZone } from "@/shared/i18n";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import { consumeRateLimit } from "@/shared/security";
import { MarketplaceError } from "./errors";
import { publishTradeRealtimeEvent } from "./realtime-helper";
import {
  tradeContactDisclosures,
  tradeProgressUpdates,
  tradeTransactionEvents,
  tradeTransactions,
} from "./schema";
import {
  isSameTradeParty,
  partyKey,
  resolvePartyNotificationAccountIds,
  resolveTradePartyDisplayMap,
  type TradePartyRef,
} from "./self-trade-guard";
import {
  enqueueTransactionEmails,
  getTradeTransactionDetail,
  getTxAppUrl,
  resolveActorSideInTransaction,
  rethrowTxError,
  TRADE_CONTACT_CHANNELS,
  type TradeContactChannel,
  type TradeTransactionDetailView,
  type TransactionDeps,
} from "./transaction-service";

export const TRADE_INACTIVITY_EXPIRE_JOB_NAME =
  "marketplace.expire_inactive_transactions" as const;

export interface CollaborationDeps extends TransactionDeps {
  redis: Redis;
  progressRateLimitPerHour?: number;
  inactivityExpireDays?: number;
}

const CHANNEL_LABELS: Record<TradeContactChannel, string> = {
  email: "Email 邮箱",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
  phone: "电话",
  other: "其他约定渠道",
};

/**
 * 仅在 InProgress 状态下，按单笔交易向对手方显式授权披露联系方式：
 * - 严禁 Suspended 商家或 Editor 发起；
 * - 仅投递 #33 邮件提醒前往工作台登录查看，邮件正文绝不含任何联系方式明文。
 */
export async function discloseTransactionContact(
  deps: CollaborationDeps,
  input: {
    transactionPublicId: string;
    actorAccountId: number;
    channelType: TradeContactChannel;
    contactValue: string;
    note?: string;
  }
): Promise<TradeTransactionDetailView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getTxAppUrl(deps);

  if (!(TRADE_CONTACT_CHANNELS as readonly string[]).includes(input.channelType)) {
    throw new MarketplaceError("INVALID_CONTACT_CHANNEL", 400, "不支持的联系方式渠道类型");
  }
  const contactValue = input.contactValue.trim();
  if (contactValue.length < 2 || contactValue.length > 300) {
    throw new MarketplaceError(
      "INVALID_CONTACT_VALUE",
      400,
      "联系方式内容长度须在 2 至 300 字符之间"
    );
  }
  const noteText = (input.note ?? "").trim().slice(0, 300);

  try {
    await withPublicIdCollisionRetry(async (contactPublicId) => {
      await deps.db.transaction(async (tx) => {
        const locked = await tx
          .select()
          .from(tradeTransactions)
          .where(eq(tradeTransactions.publicId, input.transactionPublicId))
          .for("update")
          .limit(1);
        const row = locked[0];
        if (!row) {
          throw new MarketplaceError("TRANSACTION_NOT_FOUND", 404, "对应交易记录不存在");
        }

        const actorSide = await resolveActorSideInTransaction(deps.db, row, input.actorAccountId, {
          blockSuspendedMerchant: true,
        });

        if (row.status !== "InProgress") {
          throw new MarketplaceError(
            "INVALID_TRANSACTION_STATUS",
            409,
            `交易处于 ${row.status} 状态，仅 InProgress 状态可授权交换联系方式`
          );
        }

        const inserted = await tx
          .insert(tradeContactDisclosures)
          .values({
            publicId: contactPublicId,
            transactionId: row.id,
            discloserPartyType: actorSide.party.partyType,
            discloserPartyId: actorSide.party.partyId,
            discloserActorAccountId: input.actorAccountId,
            recipientPartyType: actorSide.counterparty.partyType,
            recipientPartyId: actorSide.counterparty.partyId,
            channelType: input.channelType,
            contactValue,
            note: noteText,
            createdAt: now,
          })
          .returning();
        const disclosure = inserted[0]!;

        await tx
          .update(tradeTransactions)
          .set({
            lastMeaningfulActivityAt: now,
            updatedAt: now,
          })
          .where(eq(tradeTransactions.id, row.id));

        await tx.insert(tradeTransactionEvents).values({
          transactionId: row.id,
          fromStatus: "InProgress",
          toStatus: "InProgress",
          eventType: "contact_disclosed",
          actorAccountId: input.actorAccountId,
          actorPartyType: actorSide.party.partyType,
          actorPartyId: actorSide.party.partyId,
          reason: `DISCLOSED_${input.channelType.toUpperCase()}`,
          createdAt: now,
        });

        const [partyMap, counterpartyRecipients] = await Promise.all([
          resolveTradePartyDisplayMap(deps.db, [actorSide.party]),
          resolvePartyNotificationAccountIds(deps.db, actorSide.counterparty),
        ]);
        const discloserDisplay =
          partyMap.get(partyKey(actorSide.party))?.displayName ??
          `${actorSide.party.partyType}#${actorSide.party.partyId}`;
        const channelTypeLabel = CHANNEL_LABELS[input.channelType] ?? input.channelType;
        const transactionUrl = `${appUrl}/transactions/${encodeURIComponent(row.publicId)}`;

        await enqueueTransactionEmails(tx, deps.db, clock, {
          eventType: "marketplace.contact.disclosed.v1",
          idempotencyPrefix: `tx_contact_disclosed:${disclosure.id}`,
          recipientAccountIds: counterpartyRecipients,
          variablesBuilder: () => ({
            transactionPublicId: row.publicId,
            discloserPartyDisplayName: discloserDisplay,
            channelTypeLabel,
            transactionUrl,
          }),
        });
      });
    });

    const detail = await getTradeTransactionDetail(deps.db, input.transactionPublicId, input.actorAccountId);
    await publishTradeRealtimeEvent(
      [detail.buyer, detail.seller],
      "trade.transaction_updated",
      {
        action: "contact_disclosed",
        transactionPublicId: detail.publicId,
      },
      deps.redis
    );
    return detail;
  } catch (err) {
    rethrowTxError(err);
  }
}

/**
 * 撤回己方先前授权披露的单条联系方式（仅原披露主体及企业现有效授权成员可操作）。
 */
export async function revokeTransactionContact(
  deps: TransactionDeps,
  input: {
    transactionPublicId: string;
    contactPublicId: string;
    actorAccountId: number;
  }
): Promise<TradeTransactionDetailView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  try {
    await deps.db.transaction(async (tx) => {
      const lockedTx = await tx
        .select()
        .from(tradeTransactions)
        .where(eq(tradeTransactions.publicId, input.transactionPublicId))
        .for("update")
        .limit(1);
      const row = lockedTx[0];
      if (!row) {
        throw new MarketplaceError("TRANSACTION_NOT_FOUND", 404, "对应交易记录不存在");
      }

      const dRows = await tx
        .select()
        .from(tradeContactDisclosures)
        .where(
          and(
            eq(tradeContactDisclosures.transactionId, row.id),
            eq(tradeContactDisclosures.publicId, input.contactPublicId)
          )
        )
        .for("update")
        .limit(1);
      const disclosure = dRows[0];
      if (!disclosure) {
        throw new MarketplaceError("CONTACT_DISCLOSURE_NOT_FOUND", 404, "对应联系方式授权记录不存在");
      }

      const discloserParty: TradePartyRef = {
        partyType: disclosure.discloserPartyType as "member" | "merchant",
        partyId: disclosure.discloserPartyId,
      };
      const buyerParty: TradePartyRef = {
        partyType: row.buyerPartyType as "member" | "merchant",
        partyId: row.buyerPartyId,
      };
      const discloserSide = isSameTradeParty(discloserParty, buyerParty) ? "buyer" : "seller";

      const actorSide = await resolveActorSideInTransaction(deps.db, row, input.actorAccountId, {
        preferredSide: discloserSide,
        blockSuspendedMerchant: false,
      });
      if (!isSameTradeParty(actorSide.party, discloserParty)) {
        throw new MarketplaceError(
          "FORBIDDEN",
          403,
          "仅原披露联系方式的一方主体（或现有效授权交易成员）可撤回访问授权"
        );
      }

      if (disclosure.revokedAt !== null) {
        throw new MarketplaceError("CONTACT_ALREADY_REVOKED", 409, "该联系方式授权已被撤回");
      }

      await tx
        .update(tradeContactDisclosures)
        .set({
          revokedAt: now,
          revokedByAccountId: input.actorAccountId,
        })
        .where(eq(tradeContactDisclosures.id, disclosure.id));

      await tx.insert(tradeTransactionEvents).values({
        transactionId: row.id,
        fromStatus: row.status,
        toStatus: row.status,
        eventType: "contact_revoked",
        actorAccountId: input.actorAccountId,
        actorPartyType: actorSide.party.partyType,
        actorPartyId: actorSide.party.partyId,
        reason: `REVOKED_${disclosure.channelType.toUpperCase()}`,
        createdAt: now,
      });
    });

    const detail = await getTradeTransactionDetail(deps.db, input.transactionPublicId, input.actorAccountId);
    await publishTradeRealtimeEvent(
      [detail.buyer, detail.seller],
      "trade.transaction_updated",
      {
        action: "contact_revoked",
        transactionPublicId: detail.publicId,
      },
      deps.redis
    );
    return detail;
  } catch (err) {
    rethrowTxError(err);
  }
}

/**
 * 追加式参与方自述进度备注（Progress Update）：
 * - 限频防刷并刷新 lastMeaningfulActivityAt；
 * - 严禁改变交易主状态或触碰原 Trade Topic 排序；
 * - 投递 #32 邮件（trade_updates 可退订 + RFC 8058，绝不含进度文本明文）。
 */
export async function addTransactionProgressUpdate(
  deps: CollaborationDeps,
  input: {
    transactionPublicId: string;
    actorAccountId: number;
    body: string;
  }
): Promise<TradeTransactionDetailView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const env = getEnv();
  const appUrl = getTxAppUrl(deps);

  const bodyText = input.body.trim();
  if (bodyText.length < 2 || bodyText.length > 1000) {
    throw new MarketplaceError(
      "INVALID_PROGRESS_BODY",
      400,
      "进度说明内容长度须在 2 至 1000 字符之间"
    );
  }

  try {
    await withPublicIdCollisionRetry(async (progressPublicId) => {
      await deps.db.transaction(async (tx) => {
        const locked = await tx
          .select()
          .from(tradeTransactions)
          .where(eq(tradeTransactions.publicId, input.transactionPublicId))
          .for("update")
          .limit(1);
        const row = locked[0];
        if (!row) {
          throw new MarketplaceError("TRANSACTION_NOT_FOUND", 404, "对应交易记录不存在");
        }

        const actorSide = await resolveActorSideInTransaction(deps.db, row, input.actorAccountId, {
          blockSuspendedMerchant: true,
        });

        if (row.status !== "InProgress" && row.status !== "CompletionPending") {
          throw new MarketplaceError(
            "INVALID_TRANSACTION_STATUS",
            409,
            `交易已处于 ${row.status} 终态，禁止继续新增进度备注`
          );
        }

        const hourlyLimit =
          deps.progressRateLimitPerHour ?? env.TRADE_PROGRESS_RATE_LIMIT_PER_HOUR;
        const rl = await consumeRateLimit(
          deps.redis,
          `marketplace:progress:${row.id}:${actorSide.party.partyType}:${actorSide.party.partyId}`,
          { limit: hourlyLimit, windowSeconds: 3600 }
        );
        if (!rl.allowed) {
          throw new MarketplaceError(
            "PROGRESS_RATE_LIMITED",
            429,
            "进度备注提交过于频繁，请稍后再试（严禁借高频无效刷屏延长交易有效期）"
          );
        }

        const inserted = await tx
          .insert(tradeProgressUpdates)
          .values({
            publicId: progressPublicId,
            transactionId: row.id,
            authorPartyType: actorSide.party.partyType,
            authorPartyId: actorSide.party.partyId,
            authorActorAccountId: input.actorAccountId,
            body: bodyText,
            createdAt: now,
          })
          .returning();
        const prog = inserted[0]!;

        await tx
          .update(tradeTransactions)
          .set({
            lastMeaningfulActivityAt: now,
            updatedAt: now,
          })
          .where(eq(tradeTransactions.id, row.id));

        await tx.insert(tradeTransactionEvents).values({
          transactionId: row.id,
          fromStatus: row.status,
          toStatus: row.status,
          eventType: "progress_added",
          actorAccountId: input.actorAccountId,
          actorPartyType: actorSide.party.partyType,
          actorPartyId: actorSide.party.partyId,
          reason: `PROGRESS_ADDED_${prog.publicId}`,
          createdAt: now,
        });

        const [partyMap, counterpartyRecipients] = await Promise.all([
          resolveTradePartyDisplayMap(deps.db, [actorSide.party]),
          resolvePartyNotificationAccountIds(deps.db, actorSide.counterparty),
        ]);
        const actorDisplay =
          partyMap.get(partyKey(actorSide.party))?.displayName ??
          `${actorSide.party.partyType}#${actorSide.party.partyId}`;
        const transactionUrl = `${appUrl}/transactions/${encodeURIComponent(row.publicId)}`;

        await enqueueTransactionEmails(tx, deps.db, clock, {
          eventType: "marketplace.progress.created.v1",
          idempotencyPrefix: `tx_progress_added:${prog.id}`,
          recipientAccountIds: counterpartyRecipients,
          variablesBuilder: () => ({
            transactionPublicId: row.publicId,
            actorPartyDisplayName: actorDisplay,
            transactionUrl,
          }),
        });
      });
    });

    const detail = await getTradeTransactionDetail(deps.db, input.transactionPublicId, input.actorAccountId);
    await publishTradeRealtimeEvent(
      [detail.buyer, detail.seller],
      "trade.progress_created",
      {
        transactionPublicId: detail.publicId,
        status: detail.status,
      },
      deps.redis
    );
    return detail;
  } catch (err) {
    rethrowTxError(err);
  }
}

/**
 * Worker 定时扫描长期无有效参与方活动的 InProgress 交易，幂等转为不可逆 Expired 终态（#40）：
 * - 绝不触碰 CompletionPending（须由独立确认超时机制先处理）与既有终态；
 * - Expired 仅表示记录归档结束，不代表履约或付款失败。
 */
export async function expireInactiveTradeTransactions(
  deps: Pick<CollaborationDeps, "db" | "clock" | "appUrl" | "inactivityExpireDays">,
  options: { batchSize?: number } = {}
): Promise<{ scannedCount: number; expiredCount: number }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const env = getEnv();
  const appUrl = getTxAppUrl(deps);
  const expireDays = deps.inactivityExpireDays ?? env.TRADE_INACTIVITY_EXPIRE_DAYS;
  const cutoff = new Date(now.getTime() - expireDays * 24 * 3600_000);
  const batchSize = Math.min(200, Math.max(10, options.batchSize ?? 100));

  const candidates = await deps.db
    .select({ id: tradeTransactions.id })
    .from(tradeTransactions)
    .where(
      and(
        eq(tradeTransactions.status, "InProgress"),
        lte(tradeTransactions.lastMeaningfulActivityAt, cutoff)
      )
    )
    .limit(batchSize);

  let scannedCount = 0;
  let expiredCount = 0;

  for (const cand of candidates) {
    scannedCount += 1;
    const processed = await deps.db.transaction(async (tx) => {
      const locked = await tx
        .select()
        .from(tradeTransactions)
        .where(eq(tradeTransactions.id, cand.id))
        .for("update", { skipLocked: true })
        .limit(1);
      const row = locked[0];
      if (
        !row ||
        row.status !== "InProgress" ||
        row.lastMeaningfulActivityAt.getTime() > cutoff.getTime()
      ) {
        return false;
      }

      const upd = await tx
        .update(tradeTransactions)
        .set({
          status: "Expired",
          expiredAt: now,
          updatedAt: now,
        })
        .where(and(eq(tradeTransactions.id, row.id), eq(tradeTransactions.status, "InProgress")))
        .returning({ id: tradeTransactions.id });
      if (upd.length === 0) return false;

      await tx.insert(tradeTransactionEvents).values({
        transactionId: row.id,
        fromStatus: "InProgress",
        toStatus: "Expired",
        eventType: "expired",
        actorAccountId: null,
        actorPartyType: null,
        actorPartyId: null,
        reason: "AUTO_EXPIRED_INACTIVITY",
        createdAt: now,
      });

      const buyerParty: TradePartyRef = {
        partyType: row.buyerPartyType as "member" | "merchant",
        partyId: row.buyerPartyId,
      };
      const sellerParty: TradePartyRef = {
        partyType: row.sellerPartyType as "member" | "merchant",
        partyId: row.sellerPartyId,
      };
      const [buyerRecipients, sellerRecipients] = await Promise.all([
        resolvePartyNotificationAccountIds(deps.db, buyerParty),
        resolvePartyNotificationAccountIds(deps.db, sellerParty),
      ]);
      const transactionUrl = `${appUrl}/transactions/${encodeURIComponent(row.publicId)}`;

      await enqueueTransactionEmails(tx, deps.db, clock, {
        eventType: "marketplace.transaction.expired.v1",
        idempotencyPrefix: `tx_expired:${row.id}`,
        recipientAccountIds: [...buyerRecipients, ...sellerRecipients],
        variablesBuilder: ({ locale, timeZone }) => ({
          transactionPublicId: row.publicId,
          expiredAtFormatted: formatDateTimeInZone(now, { locale, timeZone }),
          transactionUrl,
        }),
      });

      return {
        publicId: row.publicId,
        buyerParty,
        sellerParty,
      };
    });

    if (processed) {
      expiredCount += 1;
      await publishTradeRealtimeEvent(
        [processed.buyerParty, processed.sellerParty],
        "trade.transaction_updated",
        {
          action: "expired",
          transactionPublicId: processed.publicId,
          status: "Expired",
        }
      );
    }
  }

  return { scannedCount, expiredCount };
}

/**
 * 原 Trade Topic 进入 Disputed 争议冻结时，向其下全部未完结交易（InProgress / CompletionPending）
 * 双方发送风险警示 #41（绝不自动改变任何存量交易主状态）。
 */
export async function notifyOpenTransactionsOfDisputedTopic(
  deps: Pick<TransactionDeps, "db" | "clock" | "appUrl">,
  input: {
    topicId: number;
    topicPublicId: string;
    topicTitle?: string;
  }
): Promise<{ notifiedTransactionCount: number }> {
  const clock = deps.clock ?? systemClock;
  const appUrl = getTxAppUrl(deps);
  const topicUrl = `${appUrl}/t/${encodeURIComponent(input.topicPublicId)}`;
  const title = input.topicTitle || `Trade Topic #${input.topicPublicId}`;

  const openTxs = await deps.db
    .select()
    .from(tradeTransactions)
    .where(
      and(
        eq(tradeTransactions.tradeTopicId, input.topicId),
        eq(tradeTransactions.topicPublicId, input.topicPublicId),
        inArray(tradeTransactions.status, ["InProgress", "CompletionPending"])
      )
    );

  if (openTxs.length === 0) {
    return { notifiedTransactionCount: 0 };
  }

  for (const row of openTxs) {
    const buyerParty: TradePartyRef = {
      partyType: row.buyerPartyType as "member" | "merchant",
      partyId: row.buyerPartyId,
    };
    const sellerParty: TradePartyRef = {
      partyType: row.sellerPartyType as "member" | "merchant",
      partyId: row.sellerPartyId,
    };
    const [buyerRecipients, sellerRecipients] = await Promise.all([
      resolvePartyNotificationAccountIds(deps.db, buyerParty),
      resolvePartyNotificationAccountIds(deps.db, sellerParty),
    ]);
    const transactionUrl = `${appUrl}/transactions/${encodeURIComponent(row.publicId)}`;

    await deps.db.transaction(async (tx) => {
      await enqueueTransactionEmails(tx, deps.db, clock, {
        eventType: "discussion.trade_topic.disputed.v1",
        idempotencyPrefix: `topic_disputed:${input.topicId}:tx_${row.id}`,
        recipientAccountIds: [...buyerRecipients, ...sellerRecipients],
        variablesBuilder: () => ({
          topicTitle: title,
          transactionPublicId: row.publicId,
          topicUrl,
          transactionUrl,
        }),
      });
    });
  }

  return { notifiedTransactionCount: openTxs.length };
}

/**
 * 商家被平台置为 Suspended 时，向其名下所有未完结交易（InProgress / CompletionPending）
 * 对手方发送风险警示 #42（绝不自动取消存量交易，保留对手方单方取消权与待决响应权）。
 */
export async function notifyCounterpartiesOfSuspendedMerchant(
  deps: Pick<TransactionDeps, "db" | "clock" | "appUrl">,
  input: {
    merchantId: number;
  }
): Promise<{ notifiedTransactionCount: number }> {
  const clock = deps.clock ?? systemClock;
  const appUrl = getTxAppUrl(deps);
  const merchCtx = await getMerchantSelfTradeCheckContext(deps.db, input.merchantId);
  const merchantDisplayName = merchCtx?.displayName ?? `Merchant #${input.merchantId}`;

  const openTxs = await deps.db
    .select()
    .from(tradeTransactions)
    .where(
      and(
        inArray(tradeTransactions.status, ["InProgress", "CompletionPending"]),
        or(
          and(
            eq(tradeTransactions.buyerPartyType, "merchant"),
            eq(tradeTransactions.buyerPartyId, input.merchantId)
          ),
          and(
            eq(tradeTransactions.sellerPartyType, "merchant"),
            eq(tradeTransactions.sellerPartyId, input.merchantId)
          )
        )
      )
    );

  if (openTxs.length === 0) {
    return { notifiedTransactionCount: 0 };
  }

  for (const row of openTxs) {
    const counterparty: TradePartyRef =
      row.buyerPartyType === "merchant" && row.buyerPartyId === input.merchantId
        ? {
            partyType: row.sellerPartyType as "member" | "merchant",
            partyId: row.sellerPartyId,
          }
        : {
            partyType: row.buyerPartyType as "member" | "merchant",
            partyId: row.buyerPartyId,
          };

    const counterpartyRecipients = await resolvePartyNotificationAccountIds(
      deps.db,
      counterparty
    );
    const transactionUrl = `${appUrl}/transactions/${encodeURIComponent(row.publicId)}`;

    await deps.db.transaction(async (tx) => {
      await enqueueTransactionEmails(tx, deps.db, clock, {
        eventType: "merchant.suspended.tx_warning.v1",
        idempotencyPrefix: `merch_suspended_tx:${input.merchantId}:tx_${row.id}`,
        recipientAccountIds: counterpartyRecipients,
        variablesBuilder: () => ({
          merchantDisplayName,
          transactionPublicId: row.publicId,
          transactionUrl,
        }),
      });
    });
  }

  return { notifiedTransactionCount: openTxs.length };
}
