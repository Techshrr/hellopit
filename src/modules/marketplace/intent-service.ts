import { and, desc, eq, inArray, lte, or, sql } from "drizzle-orm";
import type Redis from "ioredis";
import {
  DiscussionError,
  getTradeTopicMetaForMarketplace,
  lockAndAssertTradeTopicActiveInTx,
} from "@/modules/discussion";
import {
  assertAccountNotMuted,
  getAccountEmailContactForNotification,
  IdentityError,
} from "@/modules/identity";
import {
  listTradeAuthorizedMerchantIdsForAccount,
  MerchantError,
} from "@/modules/merchant";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { formatDateTimeInZone } from "@/shared/i18n";
import { enqueueOutboxEvent, type DbOrTx } from "@/shared/outbox";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import { consumeRateLimit } from "@/shared/security";
import { MarketplaceError } from "./errors";
import { publishTradeRealtimeEvent } from "./realtime-helper";
import { tradeIntentEvents, tradeIntents, tradeTransactionEvents, tradeTransactions } from "./schema";
import {
  assertActorAuthorizedForParty,
  assertNoSelfTrade,
  partyKey,
  resolvePartyNotificationAccountIds,
  resolveRequesterParty,
  resolveTradePartyDisplayMap,
  type TradePartyDisplay,
  type TradePartyRef,
} from "./self-trade-guard";

export const TRADE_INTENT_EXPIRY_SCAN_JOB_NAME = "marketplace.expire_trade_intents" as const;

export const TRADE_INTENT_STATUSES = [
  "Pending",
  "Accepted",
  "Declined",
  "Withdrawn",
  "Expired",
  "ClosedByTopic",
] as const;

export type TradeIntentStatus = (typeof TRADE_INTENT_STATUSES)[number];

export const TRADE_TRANSACTION_STATUSES = [
  "InProgress",
  "CompletionPending",
  "Completed",
  "Cancelled",
  "Expired",
] as const;

export type TradeTransactionStatus = (typeof TRADE_TRANSACTION_STATUSES)[number];

export interface MarketplaceDeps {
  db: Database;
  redis: Redis;
  clock?: Clock;
  appUrl?: string;
  intentExpiryHours?: number;
  intentDeclineCooldownMinutes?: number;
  intentDailyLimitPerParty?: number;
}

export interface TradeIntentView {
  publicId: string;
  topicPublicId: string;
  topicTitle: string;
  tradeKind: "sell" | "service" | "buy";
  status: TradeIntentStatus;
  poster: TradePartyDisplay;
  requester: TradePartyDisplay;
  buyer: TradePartyDisplay;
  seller: TradePartyDisplay;
  note: string;
  decisionReason: string;
  expiresAt: string;
  decidedAt: string | null;
  transactionPublicId: string | null;
  createdAt: string;
  viewerPerspective: "sent" | "received" | "participant";
}

export interface AcceptTradeIntentResult {
  intent: TradeIntentView;
  transaction: {
    publicId: string;
    tradeTopicPublicId: string;
    tradeKind: "sell" | "service" | "buy";
    status: "InProgress";
    priceAmountSnapshot: string | null;
    currencySnapshot: string | null;
    isNegotiableSnapshot: boolean;
    createdAt: string;
  };
}

function getAppUrl(deps: Pick<MarketplaceDeps, "appUrl">): string {
  return (deps.appUrl ?? process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

function rethrowMappedError(error: unknown): never {
  if (error instanceof MarketplaceError) {
    throw error;
  }
  if (
    error instanceof DiscussionError ||
    error instanceof IdentityError ||
    error instanceof MerchantError
  ) {
    throw new MarketplaceError(error.code, error.status, error.message);
  }
  throw error;
}

function extractPgErrorInfo(error: unknown): { code?: string; constraint?: string } {
  if (!error || typeof error !== "object") {
    return {};
  }
  const obj = error as {
    code?: unknown;
    constraint?: unknown;
    cause?: { code?: unknown; constraint?: unknown };
  };
  const code =
    typeof obj.code === "string"
      ? obj.code
      : typeof obj.cause?.code === "string"
        ? obj.cause.code
        : undefined;
  const constraint =
    typeof obj.constraint === "string"
      ? obj.constraint
      : typeof obj.cause?.constraint === "string"
        ? obj.cause.constraint
        : undefined;
  return { code, constraint };
}

function sanitizeSnapshotPrice(
  priceAmount: string | null,
  currency: string | null
): { priceAmountSnapshot: string | null; currencySnapshot: string | null } {
  let normalizedPrice: string | null = null;
  if (priceAmount) {
    const trimmed = priceAmount.trim();
    if (/^\d{1,12}(\.\d{1,8})?$/.test(trimmed)) {
      normalizedPrice = trimmed;
    }
  }
  let normalizedCurrency: string | null = null;
  if (currency) {
    const upper = currency.trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(upper)) {
      normalizedCurrency = upper;
    }
  }
  return {
    priceAmountSnapshot: normalizedPrice,
    currencySnapshot: normalizedCurrency,
  };
}

async function enqueueIntentEmails(
  tx: DbOrTx,
  db: Database,
  clock: Clock,
  input: {
    eventType: string;
    idempotencyPrefix: string;
    recipientAccountIds: number[];
    variablesBuilder: (contact: { locale: string; timeZone: string }) => Record<string, string | number | boolean>;
  }
): Promise<void> {
  const uniqueIds = Array.from(
    new Set(input.recipientAccountIds.filter((id) => Number.isInteger(id) && id > 0))
  );
  for (const accountId of uniqueIds) {
    const contact = await getAccountEmailContactForNotification(db, accountId);
    if (!contact || !contact.email || !contact.emailVerified) {
      continue;
    }
    const vars = input.variablesBuilder({
      locale: contact.locale,
      timeZone: contact.timeZone,
    });
    await enqueueOutboxEvent(tx, {
      eventType: input.eventType,
      idempotencyKey: `${input.idempotencyPrefix}:acct_${accountId}`,
      payload: {
        to: contact.email,
        recipientAccountId: accountId,
        locale: contact.locale,
        timeZone: contact.timeZone,
        variables: vars,
      },
      clock,
    });
  }
}

async function buildTradeIntentViews(
  db: Database,
  rows: Array<typeof tradeIntents.$inferSelect>,
  viewerAccountIds?: {
    personalAccountId: number;
    merchantIds: number[];
  }
): Promise<TradeIntentView[]> {
  if (rows.length === 0) return [];

  const parties: TradePartyRef[] = [];
  const txIds: number[] = [];
  const topicPublicIds = new Set<string>();
  for (const r of rows) {
    parties.push(
      { partyType: r.posterPartyType as "member" | "merchant", partyId: r.posterPartyId },
      { partyType: r.requesterPartyType as "member" | "merchant", partyId: r.requesterPartyId },
      { partyType: r.buyerPartyType as "member" | "merchant", partyId: r.buyerPartyId },
      { partyType: r.sellerPartyType as "member" | "merchant", partyId: r.sellerPartyId }
    );
    if (r.transactionId) {
      txIds.push(r.transactionId);
    }
    topicPublicIds.add(r.topicPublicId);
  }

  const [partyMap, txRows, topicTitlePairs] = await Promise.all([
    resolveTradePartyDisplayMap(db, parties),
    txIds.length > 0
      ? db
          .select({ id: tradeTransactions.id, publicId: tradeTransactions.publicId })
          .from(tradeTransactions)
          .where(inArray(tradeTransactions.id, txIds))
      : Promise.resolve([]),
    Promise.all(
      Array.from(topicPublicIds).map(async (pid) => {
        try {
          const meta = await getTradeTopicMetaForMarketplace(db, pid);
          return [pid, meta.title] as const;
        } catch {
          return [pid, `Trade Topic #${pid}`] as const;
        }
      })
    ),
  ]);

  const txPublicIdMap = new Map(txRows.map((t) => [t.id, t.publicId]));
  const topicTitleMap = new Map(topicTitlePairs);

  return rows.map((r) => {
    const posterParty: TradePartyRef = {
      partyType: r.posterPartyType as "member" | "merchant",
      partyId: r.posterPartyId,
    };
    const requesterParty: TradePartyRef = {
      partyType: r.requesterPartyType as "member" | "merchant",
      partyId: r.requesterPartyId,
    };
    const buyerParty: TradePartyRef = {
      partyType: r.buyerPartyType as "member" | "merchant",
      partyId: r.buyerPartyId,
    };
    const sellerParty: TradePartyRef = {
      partyType: r.sellerPartyType as "member" | "merchant",
      partyId: r.sellerPartyId,
    };

    const fallbackDisplay = (p: TradePartyRef): TradePartyDisplay => ({
      partyType: p.partyType,
      partyId: p.partyId,
      publicId: "",
      displayName: `${p.partyType}#${p.partyId}`,
      slug: null,
    });

    let viewerPerspective: "sent" | "received" | "participant" = "participant";
    if (viewerAccountIds) {
      const mSet = new Set(viewerAccountIds.merchantIds);
      const isRequester =
        (requesterParty.partyType === "member" &&
          requesterParty.partyId === viewerAccountIds.personalAccountId) ||
        (requesterParty.partyType === "merchant" && mSet.has(requesterParty.partyId));
      const isPoster =
        (posterParty.partyType === "member" &&
          posterParty.partyId === viewerAccountIds.personalAccountId) ||
        (posterParty.partyType === "merchant" && mSet.has(posterParty.partyId));
      if (isRequester && !isPoster) {
        viewerPerspective = "sent";
      } else if (isPoster && !isRequester) {
        viewerPerspective = "received";
      }
    }

    return {
      publicId: r.publicId,
      topicPublicId: r.topicPublicId,
      topicTitle: topicTitleMap.get(r.topicPublicId) ?? `Trade Topic #${r.topicPublicId}`,
      tradeKind: r.tradeKind as "sell" | "service" | "buy",
      status: r.status as TradeIntentStatus,
      poster: partyMap.get(partyKey(posterParty)) ?? fallbackDisplay(posterParty),
      requester: partyMap.get(partyKey(requesterParty)) ?? fallbackDisplay(requesterParty),
      buyer: partyMap.get(partyKey(buyerParty)) ?? fallbackDisplay(buyerParty),
      seller: partyMap.get(partyKey(sellerParty)) ?? fallbackDisplay(sellerParty),
      note: r.note,
      decisionReason: r.decisionReason,
      expiresAt: r.expiresAt.toISOString(),
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      transactionPublicId: r.transactionId ? (txPublicIdMap.get(r.transactionId) ?? null) : null,
      createdAt: r.createdAt.toISOString(),
      viewerPerspective,
    };
  });
}

/**
 * 发起轻量交易意向（V2-T12）：
 * - 支持 `sell` / `service`（发起方=Buyer、发帖方=Seller）与 `buy`（发起方=Seller、发帖方=Buyer）；
 * - 严禁 `deal` 创建意向（400 TRADE_KIND_UNSUPPORTED）；
 * - 4 层防自买自卖矩阵 + 同主体同帖 Pending 部分唯一索引（409 INTENT_ALREADY_PENDING）。
 */
export async function createTradeIntent(
  deps: MarketplaceDeps,
  input: {
    topicPublicId: string;
    actorAccountId: number;
    requesterMerchantPublicId?: string | null;
    note?: string;
  }
): Promise<TradeIntentView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const env = getEnv();
  const appUrl = getAppUrl(deps);

  try {
    const actorContact = await getAccountEmailContactForNotification(
      deps.db,
      input.actorAccountId
    );
    if (!actorContact || !actorContact.emailVerified) {
      throw new MarketplaceError(
        "EMAIL_NOT_VERIFIED",
        403,
        "请先完成邮箱验证后再发起交易意向"
      );
    }

    await assertAccountNotMuted(deps.db, input.actorAccountId, now);

    const topicMeta = await getTradeTopicMetaForMarketplace(deps.db, input.topicPublicId);
    if (topicMeta.topicStatus !== "active" || topicMeta.tradeStatus !== "Active") {
      throw new MarketplaceError(
        "TOPIC_NOT_ACTIVE",
        409,
        "当前 Trade Topic 尚未处于 Active 状态，暂不支持发起交易意向"
      );
    }
    if (topicMeta.tradeKind === "deal") {
      throw new MarketplaceError(
        "TRADE_KIND_UNSUPPORTED",
        400,
        "deal 属于纯优惠情报分享，不支持发起交易意向或建立交易记录"
      );
    }

    const { party: requesterParty, displayName: requesterDisplayName } =
      await resolveRequesterParty(deps.db, input.actorAccountId, input.requesterMerchantPublicId);

    const posterParty: TradePartyRef = {
      partyType: topicMeta.posterPartyType,
      partyId: topicMeta.posterPartyId,
    };

    await assertNoSelfTrade(deps.db, {
      partyA: posterParty,
      partyB: requesterParty,
      actorAccountIdsA: [topicMeta.posterAccountId],
      actorAccountIdsB: [input.actorAccountId],
    });

    const buyerParty = topicMeta.tradeKind === "buy" ? posterParty : requesterParty;
    const sellerParty = topicMeta.tradeKind === "buy" ? requesterParty : posterParty;

    // 校验拒绝冷却与主体每日限频
    const cooldownKey = `marketplace:intent:decline_cd:${topicMeta.topicId}:${requesterParty.partyType}:${requesterParty.partyId}`;
    const inCooldown = await deps.redis.get(cooldownKey);
    if (inCooldown) {
      throw new MarketplaceError(
        "INTENT_DECLINE_COOLDOWN",
        429,
        "该主题之前的交易意向刚被拒绝，请等待冷却期结束后再重新发起"
      );
    }

    const dailyLimit = deps.intentDailyLimitPerParty ?? env.TRADE_INTENT_DAILY_LIMIT_PER_PARTY;
    const dayBucket = now.toISOString().slice(0, 10);
    const rl = await consumeRateLimit(
      deps.redis,
      `marketplace:intent:daily:${requesterParty.partyType}:${requesterParty.partyId}:${dayBucket}`,
      { limit: dailyLimit, windowSeconds: 86400 }
    );
    if (!rl.allowed) {
      throw new MarketplaceError(
        "INTENT_DAILY_RATE_LIMITED",
        429,
        "该交易主体今日发起交易意向次数已达上限，请明日再试"
      );
    }

    const note = (input.note ?? "").trim();
    if (note.length > 1000) {
      throw new MarketplaceError("INVALID_INTENT_NOTE", 400, "交易意向说明不能超过 1000 字符");
    }

    const expiryHours = deps.intentExpiryHours ?? env.TRADE_INTENT_EXPIRY_HOURS;
    const expiresAt = new Date(now.getTime() + expiryHours * 3600_000);
    const posterRecipients = await resolvePartyNotificationAccountIds(
      deps.db,
      posterParty,
      topicMeta.posterAccountId
    );

    const inserted = await withPublicIdCollisionRetry(async (publicId) => {
      try {
        return await deps.db.transaction(async (tx) => {
          // 再次确认 Topic 仍未离开 Active
          await lockAndAssertTradeTopicActiveInTx(tx, { topicPublicId: input.topicPublicId });

          const rows = await tx
            .insert(tradeIntents)
            .values({
              publicId,
              tradeTopicId: topicMeta.topicId,
              topicPublicId: topicMeta.topicPublicId,
              tradeKind: topicMeta.tradeKind,
              posterPartyType: posterParty.partyType,
              posterPartyId: posterParty.partyId,
              posterAccountId: topicMeta.posterAccountId,
              requesterPartyType: requesterParty.partyType,
              requesterPartyId: requesterParty.partyId,
              requesterActorAccountId: input.actorAccountId,
              buyerPartyType: buyerParty.partyType,
              buyerPartyId: buyerParty.partyId,
              sellerPartyType: sellerParty.partyType,
              sellerPartyId: sellerParty.partyId,
              note,
              status: "Pending",
              expiresAt,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          const intentRow = rows[0]!;
          await tx.insert(tradeIntentEvents).values({
            intentId: intentRow.id,
            fromStatus: null,
            toStatus: "Pending",
            actorAccountId: input.actorAccountId,
            actorPartyType: requesterParty.partyType,
            actorPartyId: requesterParty.partyId,
            reason: note || "INTENT_CREATED",
            createdAt: now,
          });

          const intentUrl = `${appUrl}/trade-intents?focus=${encodeURIComponent(intentRow.publicId)}`;
          await enqueueIntentEmails(tx, deps.db, clock, {
            eventType: "marketplace.intent.created.v1",
            idempotencyPrefix: `intent_created:${intentRow.id}`,
            recipientAccountIds: posterRecipients,
            variablesBuilder: () => ({
              topicTitle: topicMeta.title,
              intentPublicId: intentRow.publicId,
              requesterDisplayName,
              intentUrl,
            }),
          });

          return intentRow;
        });
      } catch (err) {
        const pgInfo = extractPgErrorInfo(err);
        if (pgInfo.code === "23505" && pgInfo.constraint === "trade_intents_pending_party_uq") {
          throw new MarketplaceError(
            "INTENT_ALREADY_PENDING",
            409,
            "同一交易主体在同一主题下最多只能有一条待处理（Pending）交易意向"
          );
        }
        throw err;
      }
    });

    const views = await buildTradeIntentViews(deps.db, [inserted], {
      personalAccountId: input.actorAccountId,
      merchantIds: requesterParty.partyType === "merchant" ? [requesterParty.partyId] : [],
    });
    const view = views[0]!;
    await publishTradeRealtimeEvent(
      [
        {
          partyType: inserted.requesterPartyType as "member" | "merchant",
          partyId: inserted.requesterPartyId,
        },
        {
          partyType: inserted.posterPartyType as "member" | "merchant",
          partyId: inserted.posterPartyId,
        },
      ],
      "trade.intent_updated",
      {
        action: "created",
        intentPublicId: view.publicId,
        topicPublicId: inserted.topicPublicId,
        status: view.status,
      },
      deps.redis
    );
    return view;
  } catch (err) {
    rethrowMappedError(err);
  }
}

/**
 * 发帖方（或有效 Verified 商家 Owner / Trade Manager）接受交易意向并原子建单（V2-T12）：
 * - 严格遵守全局固定锁序：`topics` -> `trade_details` -> `trade_intents` -> `trade_transactions`；
 * - 若同一 Trade Topic 下已存在 InProgress / CompletionPending 交易且未显式确认 `confirmMultiTransaction`，
 *   返回 `409 MULTI_TRANSACTION_CONFIRM_REQUIRED` 防止单件商品误重承诺；
 * - `Editor` 与已撤权员工返回 403；禁止同一人既作发起人又作接受人。
 */
export async function acceptTradeIntent(
  deps: MarketplaceDeps,
  input: {
    intentPublicId: string;
    actorAccountId: number;
    confirmMultiTransaction?: boolean;
  }
): Promise<AcceptTradeIntentResult> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getAppUrl(deps);

  try {
    const actorContact = await getAccountEmailContactForNotification(
      deps.db,
      input.actorAccountId
    );
    if (!actorContact || !actorContact.emailVerified) {
      throw new MarketplaceError(
        "EMAIL_NOT_VERIFIED",
        403,
        "请先完成邮箱验证后再接受交易意向"
      );
    }

    const preLookup = await deps.db
      .select({
        id: tradeIntents.id,
        topicPublicId: tradeIntents.topicPublicId,
      })
      .from(tradeIntents)
      .where(eq(tradeIntents.publicId, input.intentPublicId))
      .limit(1);

    const baseIntent = preLookup[0];
    if (!baseIntent) {
      throw new MarketplaceError("INTENT_NOT_FOUND", 404, "对应交易意向不存在");
    }

    const result = await withPublicIdCollisionRetry(async (txPublicId) => {
      return deps.db.transaction(async (tx) => {
        // 全局固定锁序第 1 步：锁定 discussion.topics -> discussion.trade_details
        const lockedTopic = await lockAndAssertTradeTopicActiveInTx(tx, {
          topicPublicId: baseIntent.topicPublicId,
        });

        // 全局固定锁序第 2 步：锁定 marketplace.trade_intents
        const lockedIntents = await tx
          .select()
          .from(tradeIntents)
          .where(eq(tradeIntents.id, baseIntent.id))
          .for("update")
          .limit(1);
        const intent = lockedIntents[0];
        if (!intent) {
          throw new MarketplaceError("INTENT_NOT_FOUND", 404, "对应交易意向不存在");
        }

        const posterParty: TradePartyRef = {
          partyType: intent.posterPartyType as "member" | "merchant",
          partyId: intent.posterPartyId,
        };
        const requesterParty: TradePartyRef = {
          partyType: intent.requesterPartyType as "member" | "merchant",
          partyId: intent.requesterPartyId,
        };

        await assertActorAuthorizedForParty(deps.db, posterParty, input.actorAccountId, {
          requireVerifiedMerchant: true,
        });

        if (intent.status !== "Pending") {
          throw new MarketplaceError(
            "INTENT_ALREADY_DECIDED",
            409,
            `该交易意向当前处于 ${intent.status} 终态，不可再接受建单`
          );
        }

        if (intent.expiresAt.getTime() <= now.getTime()) {
          throw new MarketplaceError(
            "INTENT_EXPIRED",
            409,
            "该交易意向已超过有效期限，请等待或让对方重新发起"
          );
        }

        await assertNoSelfTrade(deps.db, {
          partyA: posterParty,
          partyB: requesterParty,
          actorAccountIdsA: [input.actorAccountId, intent.posterAccountId],
          actorAccountIdsB: [intent.requesterActorAccountId],
        });

        // 检查同一 Topic 是否已存在进行中的正式交易，触发二次防误操作确认（同时校验整型主键与 publicId）
        const activeCountRes = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(tradeTransactions)
          .where(
            and(
              eq(tradeTransactions.tradeTopicId, intent.tradeTopicId),
              eq(tradeTransactions.topicPublicId, intent.topicPublicId),
              inArray(tradeTransactions.status, ["InProgress", "CompletionPending"])
            )
          );
        const activeTransactionCount = activeCountRes[0]?.count ?? 0;
        if (activeTransactionCount > 0 && !input.confirmMultiTransaction) {
          throw new MarketplaceError(
            "MULTI_TRANSACTION_CONFIRM_REQUIRED",
            409,
            `该主题下当前已有 ${activeTransactionCount} 笔进行中交易，再次接受将新建一笔独立交易；如确定库存/服务容量允许请确认后继续`,
            { activeTransactionCount }
          );
        }

        const priceSnap = sanitizeSnapshotPrice(lockedTopic.priceAmount, lockedTopic.currency);

        const createdTxs = await tx
          .insert(tradeTransactions)
          .values({
            publicId: txPublicId,
            tradeTopicId: intent.tradeTopicId,
            topicPublicId: intent.topicPublicId,
            tradeIntentId: intent.id,
            tradeKind: intent.tradeKind,
            buyerPartyType: intent.buyerPartyType,
            buyerPartyId: intent.buyerPartyId,
            sellerPartyType: intent.sellerPartyType,
            sellerPartyId: intent.sellerPartyId,
            openedByAccountId: input.actorAccountId,
            priceAmountSnapshot: priceSnap.priceAmountSnapshot,
            currencySnapshot: priceSnap.currencySnapshot,
            isNegotiableSnapshot: lockedTopic.isNegotiable,
            status: "InProgress",
            lastMeaningfulActivityAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        const txRow = createdTxs[0]!;

        const updatedIntents = await tx
          .update(tradeIntents)
          .set({
            status: "Accepted",
            decidedAt: now,
            decidedByAccountId: input.actorAccountId,
            decisionReason: "ACCEPTED",
            transactionId: txRow.id,
            updatedAt: now,
          })
          .where(and(eq(tradeIntents.id, intent.id), eq(tradeIntents.status, "Pending")))
          .returning();
        if (updatedIntents.length === 0) {
          throw new MarketplaceError("INTENT_ALREADY_DECIDED", 409, "交易意向状态已发生变化");
        }

        await tx.insert(tradeIntentEvents).values({
          intentId: intent.id,
          fromStatus: "Pending",
          toStatus: "Accepted",
          actorAccountId: input.actorAccountId,
          actorPartyType: posterParty.partyType,
          actorPartyId: posterParty.partyId,
          reason: input.confirmMultiTransaction ? "ACCEPTED_MULTI_CONFIRMED" : "ACCEPTED",
          transactionId: txRow.id,
          createdAt: now,
        });

        await tx.insert(tradeTransactionEvents).values({
          transactionId: txRow.id,
          fromStatus: null,
          toStatus: "InProgress",
          eventType: "created",
          actorAccountId: input.actorAccountId,
          actorPartyType: posterParty.partyType,
          actorPartyId: posterParty.partyId,
          reason: "INTENT_ACCEPTED",
          createdAt: now,
        });

        const requesterRecipients = await resolvePartyNotificationAccountIds(
          deps.db,
          requesterParty,
          intent.requesterActorAccountId
        );
        const transactionUrl = `${appUrl}/transactions/${encodeURIComponent(txRow.publicId)}`;

        await enqueueIntentEmails(tx, deps.db, clock, {
          eventType: "marketplace.intent.accepted.v1",
          idempotencyPrefix: `intent_accepted:${intent.id}`,
          recipientAccountIds: requesterRecipients,
          variablesBuilder: () => ({
            topicTitle: lockedTopic.title,
            transactionPublicId: txRow.publicId,
            transactionUrl,
          }),
        });

        return {
          intentRow: updatedIntents[0]!,
          txRow,
        };
      });
    });

    const views = await buildTradeIntentViews(deps.db, [result.intentRow], {
      personalAccountId: input.actorAccountId,
      merchantIds:
        result.intentRow.posterPartyType === "merchant"
          ? [result.intentRow.posterPartyId]
          : [],
    });

    await publishTradeRealtimeEvent(
      [
        {
          partyType: result.intentRow.requesterPartyType as "member" | "merchant",
          partyId: result.intentRow.requesterPartyId,
        },
        {
          partyType: result.intentRow.posterPartyType as "member" | "merchant",
          partyId: result.intentRow.posterPartyId,
        },
      ],
      "trade.intent_updated",
      {
        action: "accepted",
        intentPublicId: result.intentRow.publicId,
        topicPublicId: result.intentRow.topicPublicId,
        transactionPublicId: result.txRow.publicId,
        status: "Accepted",
      },
      deps.redis
    );

    return {
      intent: views[0]!,
      transaction: {
        publicId: result.txRow.publicId,
        tradeTopicPublicId: result.txRow.topicPublicId,
        tradeKind: result.txRow.tradeKind as "sell" | "service" | "buy",
        status: "InProgress",
        priceAmountSnapshot: result.txRow.priceAmountSnapshot,
        currencySnapshot: result.txRow.currencySnapshot,
        isNegotiableSnapshot: result.txRow.isNegotiableSnapshot,
        createdAt: result.txRow.createdAt.toISOString(),
      },
    };
  } catch (err) {
    rethrowMappedError(err);
  }
}

/**
 * 发帖方（或有效授权商家成员）拒绝交易意向：Pending -> Declined，不可逆，并写入重新发起冷却期。
 */
export async function declineTradeIntent(
  deps: MarketplaceDeps,
  input: {
    intentPublicId: string;
    actorAccountId: number;
    reason?: string;
  }
): Promise<TradeIntentView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const env = getEnv();
  const appUrl = getAppUrl(deps);
  const reasonText = (input.reason ?? "").trim() || "发帖方未选择该交易意向";

  try {
    const row = await deps.db.transaction(async (tx) => {
      const locked = await tx
        .select()
        .from(tradeIntents)
        .where(eq(tradeIntents.publicId, input.intentPublicId))
        .for("update")
        .limit(1);
      const intent = locked[0];
      if (!intent) {
        throw new MarketplaceError("INTENT_NOT_FOUND", 404, "对应交易意向不存在");
      }

      const posterParty: TradePartyRef = {
        partyType: intent.posterPartyType as "member" | "merchant",
        partyId: intent.posterPartyId,
      };
      await assertActorAuthorizedForParty(deps.db, posterParty, input.actorAccountId, {
        requireVerifiedMerchant: false,
      });

      if (intent.status !== "Pending") {
        throw new MarketplaceError(
          "INTENT_ALREADY_DECIDED",
          409,
          `该交易意向当前处于 ${intent.status} 终态，无法再拒绝`
        );
      }

      const updated = await tx
        .update(tradeIntents)
        .set({
          status: "Declined",
          decidedAt: now,
          decidedByAccountId: input.actorAccountId,
          decisionReason: reasonText.slice(0, 500),
          updatedAt: now,
        })
        .where(and(eq(tradeIntents.id, intent.id), eq(tradeIntents.status, "Pending")))
        .returning();
      if (updated.length === 0) {
        throw new MarketplaceError("INTENT_ALREADY_DECIDED", 409, "交易意向状态已变更");
      }

      await tx.insert(tradeIntentEvents).values({
        intentId: intent.id,
        fromStatus: "Pending",
        toStatus: "Declined",
        actorAccountId: input.actorAccountId,
        actorPartyType: posterParty.partyType,
        actorPartyId: posterParty.partyId,
        reason: reasonText.slice(0, 500),
        createdAt: now,
      });

      let topicTitle = `Trade Topic #${intent.topicPublicId}`;
      try {
        const meta = await getTradeTopicMetaForMarketplace(deps.db, intent.topicPublicId);
        topicTitle = meta.title;
      } catch {
        // 使用保底标题
      }

      const requesterParty: TradePartyRef = {
        partyType: intent.requesterPartyType as "member" | "merchant",
        partyId: intent.requesterPartyId,
      };
      const requesterRecipients = await resolvePartyNotificationAccountIds(
        deps.db,
        requesterParty,
        intent.requesterActorAccountId
      );
      const topicUrl = `${appUrl}/t/${encodeURIComponent(intent.topicPublicId)}`;

      await enqueueIntentEmails(tx, deps.db, clock, {
        eventType: "marketplace.intent.declined.v1",
        idempotencyPrefix: `intent_declined:${intent.id}`,
        recipientAccountIds: requesterRecipients,
        variablesBuilder: () => ({
          topicTitle,
          intentPublicId: intent.publicId,
          declineReasonSummary: reasonText.slice(0, 200),
          topicUrl,
        }),
      });

      return updated[0]!;
    });

    const cooldownMinutes =
      deps.intentDeclineCooldownMinutes ?? env.TRADE_INTENT_DECLINE_COOLDOWN_MINUTES;
    if (cooldownMinutes > 0) {
      const cooldownKey = `marketplace:intent:decline_cd:${row.tradeTopicId}:${row.requesterPartyType}:${row.requesterPartyId}`;
      await deps.redis.set(cooldownKey, "1", "EX", cooldownMinutes * 60);
    }

    const views = await buildTradeIntentViews(deps.db, [row]);
    await publishTradeRealtimeEvent(
      [
        {
          partyType: row.requesterPartyType as "member" | "merchant",
          partyId: row.requesterPartyId,
        },
        {
          partyType: row.posterPartyType as "member" | "merchant",
          partyId: row.posterPartyId,
        },
      ],
      "trade.intent_updated",
      {
        action: "declined",
        intentPublicId: row.publicId,
        topicPublicId: row.topicPublicId,
        status: "Declined",
      },
      deps.redis
    );
    return views[0]!;
  } catch (err) {
    rethrowMappedError(err);
  }
}

/**
 * 发起方（或当前有效的企业商家授权成员，即使原提交人离职）撤回交易意向：Pending -> Withdrawn。
 */
export async function withdrawTradeIntent(
  deps: MarketplaceDeps,
  input: {
    intentPublicId: string;
    actorAccountId: number;
    reason?: string;
  }
): Promise<TradeIntentView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getAppUrl(deps);
  const reasonText = (input.reason ?? "").trim() || "发起方主动撤回";

  try {
    const row = await deps.db.transaction(async (tx) => {
      const locked = await tx
        .select()
        .from(tradeIntents)
        .where(eq(tradeIntents.publicId, input.intentPublicId))
        .for("update")
        .limit(1);
      const intent = locked[0];
      if (!intent) {
        throw new MarketplaceError("INTENT_NOT_FOUND", 404, "对应交易意向不存在");
      }

      const requesterParty: TradePartyRef = {
        partyType: intent.requesterPartyType as "member" | "merchant",
        partyId: intent.requesterPartyId,
      };
      await assertActorAuthorizedForParty(deps.db, requesterParty, input.actorAccountId, {
        requireVerifiedMerchant: false,
      });

      if (intent.status !== "Pending") {
        throw new MarketplaceError(
          "INTENT_ALREADY_DECIDED",
          409,
          `该交易意向当前处于 ${intent.status} 终态，无法撤回`
        );
      }

      const updated = await tx
        .update(tradeIntents)
        .set({
          status: "Withdrawn",
          decidedAt: now,
          decidedByAccountId: input.actorAccountId,
          decisionReason: reasonText.slice(0, 500),
          updatedAt: now,
        })
        .where(and(eq(tradeIntents.id, intent.id), eq(tradeIntents.status, "Pending")))
        .returning();
      if (updated.length === 0) {
        throw new MarketplaceError("INTENT_ALREADY_DECIDED", 409, "交易意向状态已变更");
      }

      await tx.insert(tradeIntentEvents).values({
        intentId: intent.id,
        fromStatus: "Pending",
        toStatus: "Withdrawn",
        actorAccountId: input.actorAccountId,
        actorPartyType: requesterParty.partyType,
        actorPartyId: requesterParty.partyId,
        reason: reasonText.slice(0, 500),
        createdAt: now,
      });

      let topicTitle = `Trade Topic #${intent.topicPublicId}`;
      try {
        const meta = await getTradeTopicMetaForMarketplace(deps.db, intent.topicPublicId);
        topicTitle = meta.title;
      } catch {
        // 使用保底标题
      }

      const posterParty: TradePartyRef = {
        partyType: intent.posterPartyType as "member" | "merchant",
        partyId: intent.posterPartyId,
      };
      const posterRecipients = await resolvePartyNotificationAccountIds(
        deps.db,
        posterParty,
        intent.posterAccountId
      );
      const topicUrl = `${appUrl}/t/${encodeURIComponent(intent.topicPublicId)}`;

      await enqueueIntentEmails(tx, deps.db, clock, {
        eventType: "marketplace.intent.withdrawn.v1",
        idempotencyPrefix: `intent_withdrawn:${intent.id}`,
        recipientAccountIds: posterRecipients,
        variablesBuilder: () => ({
          topicTitle,
          intentPublicId: intent.publicId,
          topicUrl,
        }),
      });

      return updated[0]!;
    });

    const views = await buildTradeIntentViews(deps.db, [row]);
    await publishTradeRealtimeEvent(
      [
        {
          partyType: row.requesterPartyType as "member" | "merchant",
          partyId: row.requesterPartyId,
        },
        {
          partyType: row.posterPartyType as "member" | "merchant",
          partyId: row.posterPartyId,
        },
      ],
      "trade.intent_updated",
      {
        action: "withdrawn",
        intentPublicId: row.publicId,
        topicPublicId: row.topicPublicId,
        status: "Withdrawn",
      },
      deps.redis
    );
    return views[0]!;
  } catch (err) {
    rethrowMappedError(err);
  }
}

/**
 * 原 Trade Topic 离开 Active 状态后（Completed/Closed/Expired/Disputed/Withdrawn/Hidden），
 * 幂等关闭所有尚处 Pending 的意向为 `ClosedByTopic`（保留既成 Trade Transaction）。
 */
export async function closePendingIntentsByTopic(
  deps: Pick<MarketplaceDeps, "db" | "clock" | "appUrl">,
  input: {
    topicId: number;
    topicPublicId: string;
    topicTitle?: string;
    reason: string;
    toStatus?: string;
  }
): Promise<{ closedCount: number }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getAppUrl(deps);
  const topicUrl = `${appUrl}/t/${encodeURIComponent(input.topicPublicId)}`;
  const closedReason = input.reason || `Topic left Active (${input.toStatus ?? "Closed"})`;

  let title = input.topicTitle;
  if (!title) {
    try {
      const meta = await getTradeTopicMetaForMarketplace(deps.db, input.topicPublicId);
      title = meta.title;
    } catch {
      title = `Trade Topic #${input.topicPublicId}`;
    }
  }

  const result = await deps.db.transaction(async (tx) => {
    const pendings = await tx
      .select()
      .from(tradeIntents)
      .where(and(eq(tradeIntents.tradeTopicId, input.topicId), eq(tradeIntents.status, "Pending")))
      .for("update");

    let closedCount = 0;
    const closedList: Array<{
      publicId: string;
      topicPublicId: string;
      requesterParty: TradePartyRef;
      posterParty: TradePartyRef;
    }> = [];
    for (const intent of pendings) {
      const updated = await tx
        .update(tradeIntents)
        .set({
          status: "ClosedByTopic",
          decidedAt: now,
          decisionReason: closedReason.slice(0, 500),
          updatedAt: now,
        })
        .where(and(eq(tradeIntents.id, intent.id), eq(tradeIntents.status, "Pending")))
        .returning({ id: tradeIntents.id });

      if (updated.length === 0) continue;
      closedCount += 1;
      closedList.push({
        publicId: intent.publicId,
        topicPublicId: intent.topicPublicId,
        requesterParty: {
          partyType: intent.requesterPartyType as "member" | "merchant",
          partyId: intent.requesterPartyId,
        },
        posterParty: {
          partyType: intent.posterPartyType as "member" | "merchant",
          partyId: intent.posterPartyId,
        },
      });

      await tx.insert(tradeIntentEvents).values({
        intentId: intent.id,
        fromStatus: "Pending",
        toStatus: "ClosedByTopic",
        actorAccountId: null,
        actorPartyType: null,
        actorPartyId: null,
        reason: closedReason.slice(0, 500),
        createdAt: now,
      });

      const requesterParty: TradePartyRef = {
        partyType: intent.requesterPartyType as "member" | "merchant",
        partyId: intent.requesterPartyId,
      };
      const requesterRecipients = await resolvePartyNotificationAccountIds(
        deps.db,
        requesterParty,
        intent.requesterActorAccountId
      );

      await enqueueIntentEmails(tx, deps.db, clock, {
        eventType: "marketplace.intent.closed_by_topic.v1",
        idempotencyPrefix: `intent_closed_topic:${intent.id}`,
        recipientAccountIds: requesterRecipients,
        variablesBuilder: () => ({
          topicTitle: title!,
          intentPublicId: intent.publicId,
          topicClosedReason: closedReason,
          topicUrl,
        }),
      });
    }

    return { closedCount, closedList };
  });

  for (const item of result.closedList) {
    await publishTradeRealtimeEvent(
      [item.requesterParty, item.posterParty],
      "trade.intent_updated",
      {
        action: "closed_by_topic",
        intentPublicId: item.publicId,
        topicPublicId: item.topicPublicId,
        status: "ClosedByTopic",
      }
    );
  }

  return { closedCount: result.closedCount };
}

/**
 * Worker 定时扫描超时 Pending Trade Intent（Pending -> Expired），逐单锁定防止与 Accept 死锁。
 */
export async function expirePendingTradeIntents(
  deps: Pick<MarketplaceDeps, "db" | "clock" | "appUrl">,
  options: { batchSize?: number } = {}
): Promise<{ scannedCount: number; expiredCount: number }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getAppUrl(deps);
  const batchSize = Math.min(200, Math.max(10, options.batchSize ?? 100));

  const candidates = await deps.db
    .select({ id: tradeIntents.id })
    .from(tradeIntents)
    .where(and(eq(tradeIntents.status, "Pending"), lte(tradeIntents.expiresAt, now)))
    .limit(batchSize);

  let scannedCount = 0;
  let expiredCount = 0;

  for (const cand of candidates) {
    scannedCount += 1;
    const expiredIntent = await deps.db.transaction(async (tx) => {
      // 使用 SKIP LOCKED，若同一时刻有 Accept 持有该 intent 锁则直接跳过交由 Accept 处理
      const locked = await tx
        .select()
        .from(tradeIntents)
        .where(eq(tradeIntents.id, cand.id))
        .for("update", { skipLocked: true })
        .limit(1);
      const intent = locked[0];
      if (!intent || intent.status !== "Pending" || intent.expiresAt.getTime() > now.getTime()) {
        return null;
      }

      const upd = await tx
        .update(tradeIntents)
        .set({
          status: "Expired",
          decidedAt: now,
          decisionReason: "INTENT_EXPIRED",
          updatedAt: now,
        })
        .where(and(eq(tradeIntents.id, intent.id), eq(tradeIntents.status, "Pending")))
        .returning();
      if (upd.length === 0) return null;

      await tx.insert(tradeIntentEvents).values({
        intentId: intent.id,
        fromStatus: "Pending",
        toStatus: "Expired",
        actorAccountId: null,
        actorPartyType: null,
        actorPartyId: null,
        reason: "AUTO_EXPIRED_TTL",
        createdAt: now,
      });

      const posterParty: TradePartyRef = {
        partyType: intent.posterPartyType as "member" | "merchant",
        partyId: intent.posterPartyId,
      };
      const requesterParty: TradePartyRef = {
        partyType: intent.requesterPartyType as "member" | "merchant",
        partyId: intent.requesterPartyId,
      };
      const [posterRecipients, requesterRecipients] = await Promise.all([
        resolvePartyNotificationAccountIds(deps.db, posterParty, intent.posterAccountId),
        resolvePartyNotificationAccountIds(
          deps.db,
          requesterParty,
          intent.requesterActorAccountId
        ),
      ]);

      let topicTitle = `Trade Topic #${intent.topicPublicId}`;
      try {
        const meta = await getTradeTopicMetaForMarketplace(deps.db, intent.topicPublicId);
        topicTitle = meta.title;
      } catch {
        // 保底标题
      }

      const topicUrl = `${appUrl}/t/${encodeURIComponent(intent.topicPublicId)}`;
      await enqueueIntentEmails(tx, deps.db, clock, {
        eventType: "marketplace.intent.expired.v1",
        idempotencyPrefix: `intent_expired:${intent.id}`,
        recipientAccountIds: [...posterRecipients, ...requesterRecipients],
        variablesBuilder: ({ locale, timeZone }) => ({
          topicTitle,
          intentPublicId: intent.publicId,
          expiredAtFormatted: formatDateTimeInZone(now, { locale, timeZone }),
          topicUrl,
        }),
      });

      return upd[0]!;
    });

    if (expiredIntent) {
      expiredCount += 1;
      await publishTradeRealtimeEvent(
        [
          {
            partyType: expiredIntent.requesterPartyType as "member" | "merchant",
            partyId: expiredIntent.requesterPartyId,
          },
          {
            partyType: expiredIntent.posterPartyType as "member" | "merchant",
            partyId: expiredIntent.posterPartyId,
          },
        ],
        "trade.intent_updated",
        {
          action: "expired",
          intentPublicId: expiredIntent.publicId,
          topicPublicId: expiredIntent.topicPublicId,
          status: "Expired",
        }
      );
    }
  }

  return { scannedCount, expiredCount };
}

/**
 * 查询当前登录用户及授权企业商家关联的意向列表（严禁 Editor 越权查看企业交易意向）。
 */
export async function listMyTradeIntents(
  db: Database,
  accountId: number,
  options: {
    scope?: "all" | "sent" | "received";
    status?: TradeIntentStatus;
    limit?: number;
  } = {}
): Promise<TradeIntentView[]> {
  const scope = options.scope ?? "all";
  const limit = Math.min(100, Math.max(1, options.limit ?? 50));
  const merchantIds = await listTradeAuthorizedMerchantIdsForAccount(db, accountId);

  const sentCond =
    merchantIds.length > 0
      ? or(
          and(
            eq(tradeIntents.requesterPartyType, "member"),
            eq(tradeIntents.requesterPartyId, accountId)
          ),
          and(
            eq(tradeIntents.requesterPartyType, "merchant"),
            inArray(tradeIntents.requesterPartyId, merchantIds)
          )
        )
      : and(
          eq(tradeIntents.requesterPartyType, "member"),
          eq(tradeIntents.requesterPartyId, accountId)
        );

  const receivedCond =
    merchantIds.length > 0
      ? or(
          and(
            eq(tradeIntents.posterPartyType, "member"),
            eq(tradeIntents.posterPartyId, accountId)
          ),
          and(
            eq(tradeIntents.posterPartyType, "merchant"),
            inArray(tradeIntents.posterPartyId, merchantIds)
          )
        )
      : and(
          eq(tradeIntents.posterPartyType, "member"),
          eq(tradeIntents.posterPartyId, accountId)
        );

  const scopeCond =
    scope === "sent" ? sentCond : scope === "received" ? receivedCond : or(sentCond, receivedCond);

  const whereClause = options.status
    ? and(scopeCond, eq(tradeIntents.status, options.status))
    : scopeCond;

  const rows = await db
    .select()
    .from(tradeIntents)
    .where(whereClause)
    .orderBy(desc(tradeIntents.createdAt), desc(tradeIntents.id))
    .limit(limit);

  return buildTradeIntentViews(db, rows, {
    personalAccountId: accountId,
    merchantIds,
  });
}

/**
 * 按主题查询与当前用户有关的意向（发帖方看全量收到意向，其他用户仅看自己所在主体的意向）。
 */
export async function listTopicTradeIntentsForViewer(
  db: Database,
  input: {
    topicPublicId: string;
    accountId: number;
  }
): Promise<TradeIntentView[]> {
  const topicMeta = await getTradeTopicMetaForMarketplace(db, input.topicPublicId);
  const merchantIds = await listTradeAuthorizedMerchantIdsForAccount(db, input.accountId);

  const isPoster =
    (topicMeta.posterPartyType === "member" && topicMeta.posterPartyId === input.accountId) ||
    (topicMeta.posterPartyType === "merchant" && merchantIds.includes(topicMeta.posterPartyId));

  const whereClause = isPoster
    ? eq(tradeIntents.tradeTopicId, topicMeta.topicId)
    : and(
        eq(tradeIntents.tradeTopicId, topicMeta.topicId),
        merchantIds.length > 0
          ? or(
              and(
                eq(tradeIntents.requesterPartyType, "member"),
                eq(tradeIntents.requesterPartyId, input.accountId)
              ),
              and(
                eq(tradeIntents.requesterPartyType, "merchant"),
                inArray(tradeIntents.requesterPartyId, merchantIds)
              )
            )
          : and(
              eq(tradeIntents.requesterPartyType, "member"),
              eq(tradeIntents.requesterPartyId, input.accountId)
            )
      );

  const rows = await db
    .select()
    .from(tradeIntents)
    .where(whereClause)
    .orderBy(desc(tradeIntents.createdAt), desc(tradeIntents.id))
    .limit(50);

  return buildTradeIntentViews(db, rows, {
    personalAccountId: input.accountId,
    merchantIds,
  });
}

export async function getTradeTransactionBasicByPublicId(
  db: Database,
  publicId: string
): Promise<typeof tradeTransactions.$inferSelect | null> {
  const rows = await db
    .select()
    .from(tradeTransactions)
    .where(eq(tradeTransactions.publicId, publicId))
    .limit(1);
  return rows[0] ?? null;
}
