import { and, asc, desc, eq, inArray, lte, or } from "drizzle-orm";
import type Redis from "ioredis";
import { getTradeTopicMetaForMarketplace } from "@/modules/discussion";
import {
  getAccountEmailContactForNotification,
  getPublicAuthorsByIds,
} from "@/modules/identity";
import {
  assertMerchantTradeAccess,
  getMerchantSelfTradeCheckContext,
  listTradeAuthorizedMerchantIdsForAccount,
  MerchantError,
} from "@/modules/merchant";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { formatDateTimeInZone } from "@/shared/i18n";
import { enqueueOutboxEvent, type DbOrTx } from "@/shared/outbox";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import { MarketplaceError } from "./errors";
import type { TradeTransactionStatus } from "./intent-service";
import { publishTradeRealtimeEvent } from "./realtime-helper";
import {
  tradeCompletionClaims,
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
  type TradePartyDisplay,
  type TradePartyRef,
} from "./self-trade-guard";

export const TRADE_COMPLETION_TIMEOUT_JOB_NAME = "marketplace.timeout_completion_claims" as const;

export const COMPLETION_CLAIM_STATUSES = [
  "Pending",
  "Confirmed",
  "Withdrawn",
  "Rejected",
  "TimedOut",
] as const;

export type CompletionClaimStatus = (typeof COMPLETION_CLAIM_STATUSES)[number];

export interface TransactionDeps {
  db: Database;
  redis?: Redis;
  clock?: Clock;
  appUrl?: string;
  completionConfirmHours?: number;
}

export interface TradeCompletionClaimView {
  publicId: string;
  claimantParty: TradePartyDisplay;
  claimantActorPublicId: string | null;
  claimantActorUsername: string | null;
  note: string;
  status: CompletionClaimStatus;
  expiresAt: string;
  respondedAt: string | null;
  responderParty: TradePartyDisplay | null;
  responderActorUsername: string | null;
  responseReason: string;
  createdAt: string;
}

export interface TradeTransactionEventView {
  id: number;
  fromStatus: string | null;
  toStatus: string;
  eventType: string;
  actorPartyType: string | null;
  actorPartyId: number | null;
  actorUsername: string | null;
  reason: string;
  createdAt: string;
}

export interface TradeTransactionSummaryView {
  publicId: string;
  topicPublicId: string;
  topicTitle: string;
  tradeKind: "sell" | "service" | "buy";
  status: TradeTransactionStatus;
  buyer: TradePartyDisplay;
  seller: TradePartyDisplay;
  viewerRole: "buyer" | "seller";
  priceAmountSnapshot: string | null;
  currencySnapshot: string | null;
  isNegotiableSnapshot: boolean;
  lastMeaningfulActivityAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelledByRoleLabel: string | null;
  cancelReason: string;
  expiredAt: string | null;
  createdAt: string;
}

export const TRADE_CONTACT_CHANNELS = [
  "email",
  "telegram",
  "whatsapp",
  "phone",
  "other",
] as const;

export type TradeContactChannel = (typeof TRADE_CONTACT_CHANNELS)[number];

export interface TradeContactDisclosureView {
  publicId: string;
  discloserParty: TradePartyDisplay;
  recipientParty: TradePartyDisplay;
  channelType: TradeContactChannel;
  channelTypeLabel: string;
  contactValue: string | null;
  note: string;
  revoked: boolean;
  revokedAt: string | null;
  hiddenByTerminalStatus: boolean;
  createdAt: string;
}

export interface TradeProgressUpdateView {
  publicId: string;
  authorParty: TradePartyDisplay;
  authorUsername: string | null;
  body: string;
  selfReportedDisclaimer: string;
  createdAt: string;
}

export interface MerchantSuspensionNoticeView {
  suspendedSides: Array<"buyer" | "seller">;
  message: string;
}

export interface TradeTransactionDetailView extends TradeTransactionSummaryView {
  disclaimerText: string;
  activePendingClaim: TradeCompletionClaimView | null;
  claims: TradeCompletionClaimView[];
  events: TradeTransactionEventView[];
  contactsHiddenByTerminalStatus: boolean;
  contactDisclosures: TradeContactDisclosureView[];
  progressUpdates: TradeProgressUpdateView[];
  merchantSuspensionNotice: MerchantSuspensionNoticeView | null;
}

const CONTACT_CHANNEL_LABELS: Record<TradeContactChannel, string> = {
  email: "电子邮箱",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
  phone: "联系电话",
  other: "其他约定渠道",
};

const PROGRESS_SELF_REPORTED_DISCLAIMER =
  "参与方自述进度备注，未经 HelloPit 平台核验，不代表付款或履约证明。";

const TRANSACTION_DISCLAIMER_TEXT =
  "HelloPit 仅提供信息撮合与轻量交易记录工具；交易完成仅表示参与双方各自确认交易结束，平台不核验付款、交付或履约情况，亦不提供资金托管、交易担保或赔付。";

export function getTxAppUrl(deps: Pick<TransactionDeps, "appUrl">): string {
  return (deps.appUrl ?? process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

function getAppUrl(deps: Pick<TransactionDeps, "appUrl">): string {
  return getTxAppUrl(deps);
}

export function rethrowTxError(error: unknown): never {
  if (error instanceof MarketplaceError) throw error;
  if (error instanceof MerchantError) {
    throw new MarketplaceError(error.code, error.status, error.message);
  }
  throw error;
}

function extractPgCodeAndConstraint(error: unknown): { code?: string; constraint?: string } {
  if (!error || typeof error !== "object") return {};
  const obj = error as {
    code?: unknown;
    constraint?: unknown;
    cause?: { code?: unknown; constraint?: unknown };
  };
  return {
    code:
      typeof obj.code === "string"
        ? obj.code
        : typeof obj.cause?.code === "string"
          ? obj.cause.code
          : undefined,
    constraint:
      typeof obj.constraint === "string"
        ? obj.constraint
        : typeof obj.cause?.constraint === "string"
          ? obj.cause.constraint
          : undefined,
  };
}

export async function resolveActorSideInTransaction(
  db: Database,
  txRow: typeof tradeTransactions.$inferSelect,
  actorAccountId: number,
  options: { preferredSide?: "buyer" | "seller"; blockSuspendedMerchant?: boolean } = {}
): Promise<{
  side: "buyer" | "seller";
  party: TradePartyRef;
  counterparty: TradePartyRef;
}> {
  const buyerParty: TradePartyRef = {
    partyType: txRow.buyerPartyType as "member" | "merchant",
    partyId: txRow.buyerPartyId,
  };
  const sellerParty: TradePartyRef = {
    partyType: txRow.sellerPartyType as "member" | "merchant",
    partyId: txRow.sellerPartyId,
  };

  const canActAs = async (party: TradePartyRef): Promise<{ ok: boolean; suspended: boolean }> => {
    if (party.partyType === "member") {
      return { ok: party.partyId === actorAccountId, suspended: false };
    }
    const ctx = await getMerchantSelfTradeCheckContext(db, party.partyId);
    if (!ctx) return { ok: false, suspended: false };
    try {
      await assertMerchantTradeAccess(db, party.partyId, actorAccountId);
      return { ok: true, suspended: ctx.operatingStatus === "suspended" };
    } catch {
      return { ok: false, suspended: false };
    }
  };

  const [buyerAuth, sellerAuth] = await Promise.all([
    canActAs(buyerParty),
    canActAs(sellerParty),
  ]);

  let chosenSide: "buyer" | "seller" | null = null;
  if (options.preferredSide === "buyer" && buyerAuth.ok) {
    chosenSide = "buyer";
  } else if (options.preferredSide === "seller" && sellerAuth.ok) {
    chosenSide = "seller";
  } else if (buyerAuth.ok && !sellerAuth.ok) {
    chosenSide = "buyer";
  } else if (sellerAuth.ok && !buyerAuth.ok) {
    chosenSide = "seller";
  } else if (buyerAuth.ok && sellerAuth.ok) {
    chosenSide = "buyer";
  }

  if (!chosenSide) {
    throw new MarketplaceError(
      "FORBIDDEN",
      403,
      "仅该笔交易的买方/卖方主体或其有效授权交易管理成员（Owner / Trade Manager）可访问或操作此交易"
    );
  }

  const isSuspended = chosenSide === "buyer" ? buyerAuth.suspended : sellerAuth.suspended;
  if (options.blockSuspendedMerchant && isSuspended) {
    throw new MarketplaceError(
      "MERCHANT_SUSPENDED",
      403,
      "该商家当前处于平台暂停（Suspended）状态，已冻结商家侧交易操作"
    );
  }

  return {
    side: chosenSide,
    party: chosenSide === "buyer" ? buyerParty : sellerParty,
    counterparty: chosenSide === "buyer" ? sellerParty : buyerParty,
  };
}

export async function enqueueTransactionEmails(
  tx: DbOrTx,
  db: Database,
  clock: Clock,
  input: {
    eventType: string;
    idempotencyPrefix: string;
    recipientAccountIds: number[];
    variablesBuilder: (contact: {
      locale: string;
      timeZone: string;
    }) => Record<string, string | number | boolean>;
  }
): Promise<void> {
  const uniqueIds = Array.from(
    new Set(input.recipientAccountIds.filter((id) => Number.isInteger(id) && id > 0))
  );
  for (const accountId of uniqueIds) {
    const contact = await getAccountEmailContactForNotification(db, accountId);
    if (!contact || !contact.email || !contact.emailVerified) continue;
    await enqueueOutboxEvent(tx, {
      eventType: input.eventType,
      idempotencyKey: `${input.idempotencyPrefix}:acct_${accountId}`,
      payload: {
        to: contact.email,
        recipientAccountId: accountId,
        locale: contact.locale,
        timeZone: contact.timeZone,
        variables: input.variablesBuilder({
          locale: contact.locale,
          timeZone: contact.timeZone,
        }),
      },
      clock,
    });
  }
}

async function assembleSummaryViews(
  db: Database,
  rows: Array<typeof tradeTransactions.$inferSelect>,
  viewerAccountIds: { personalAccountId: number; merchantIds: number[] }
): Promise<TradeTransactionSummaryView[]> {
  if (rows.length === 0) return [];
  const parties: TradePartyRef[] = [];
  const topicPublicIds = new Set<string>();
  for (const r of rows) {
    parties.push(
      { partyType: r.buyerPartyType as "member" | "merchant", partyId: r.buyerPartyId },
      { partyType: r.sellerPartyType as "member" | "merchant", partyId: r.sellerPartyId }
    );
    topicPublicIds.add(r.topicPublicId);
  }

  const [partyMap, topicTitlePairs] = await Promise.all([
    resolveTradePartyDisplayMap(db, parties),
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
  const topicTitleMap = new Map(topicTitlePairs);
  const mSet = new Set(viewerAccountIds.merchantIds);

  return rows.map((r) => {
    const buyerParty: TradePartyRef = {
      partyType: r.buyerPartyType as "member" | "merchant",
      partyId: r.buyerPartyId,
    };
    const sellerParty: TradePartyRef = {
      partyType: r.sellerPartyType as "member" | "merchant",
      partyId: r.sellerPartyId,
    };
    const fallback = (p: TradePartyRef): TradePartyDisplay => ({
      partyType: p.partyType,
      partyId: p.partyId,
      publicId: "",
      displayName: `${p.partyType}#${p.partyId}`,
      slug: null,
    });
    const isBuyer =
      (buyerParty.partyType === "member" &&
        buyerParty.partyId === viewerAccountIds.personalAccountId) ||
      (buyerParty.partyType === "merchant" && mSet.has(buyerParty.partyId));

    let cancelledByRoleLabel: string | null = null;
    if (r.status === "Cancelled" && r.cancelledByPartyType && r.cancelledByPartyId) {
      const cancelParty: TradePartyRef = {
        partyType: r.cancelledByPartyType as "member" | "merchant",
        partyId: r.cancelledByPartyId,
      };
      cancelledByRoleLabel = isSameTradeParty(cancelParty, buyerParty)
        ? "已由买方终止记录"
        : "已由卖方终止记录";
    }

    return {
      publicId: r.publicId,
      topicPublicId: r.topicPublicId,
      topicTitle: topicTitleMap.get(r.topicPublicId) ?? `Trade Topic #${r.topicPublicId}`,
      tradeKind: r.tradeKind as "sell" | "service" | "buy",
      status: r.status as TradeTransactionStatus,
      buyer: partyMap.get(partyKey(buyerParty)) ?? fallback(buyerParty),
      seller: partyMap.get(partyKey(sellerParty)) ?? fallback(sellerParty),
      viewerRole: isBuyer ? "buyer" : "seller",
      priceAmountSnapshot: r.priceAmountSnapshot,
      currencySnapshot: r.currencySnapshot,
      isNegotiableSnapshot: r.isNegotiableSnapshot,
      lastMeaningfulActivityAt: r.lastMeaningfulActivityAt.toISOString(),
      completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
      cancelledByRoleLabel,
      cancelReason: r.cancelReason,
      expiredAt: r.expiredAt ? r.expiredAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

/**
 * 列出当前登录成员及其拥有 Owner / Trade Manager 权商家的正式交易记录（严格排除 Editor）。
 */
export async function listMyTradeTransactions(
  db: Database,
  accountId: number,
  options: { status?: TradeTransactionStatus; limit?: number } = {}
): Promise<TradeTransactionSummaryView[]> {
  const limit = Math.min(100, Math.max(1, options.limit ?? 50));
  const merchantIds = await listTradeAuthorizedMerchantIdsForAccount(db, accountId);

  const participantCond =
    merchantIds.length > 0
      ? or(
          and(
            eq(tradeTransactions.buyerPartyType, "member"),
            eq(tradeTransactions.buyerPartyId, accountId)
          ),
          and(
            eq(tradeTransactions.sellerPartyType, "member"),
            eq(tradeTransactions.sellerPartyId, accountId)
          ),
          and(
            eq(tradeTransactions.buyerPartyType, "merchant"),
            inArray(tradeTransactions.buyerPartyId, merchantIds)
          ),
          and(
            eq(tradeTransactions.sellerPartyType, "merchant"),
            inArray(tradeTransactions.sellerPartyId, merchantIds)
          )
        )
      : or(
          and(
            eq(tradeTransactions.buyerPartyType, "member"),
            eq(tradeTransactions.buyerPartyId, accountId)
          ),
          and(
            eq(tradeTransactions.sellerPartyType, "member"),
            eq(tradeTransactions.sellerPartyId, accountId)
          )
        );

  const whereClause = options.status
    ? and(participantCond, eq(tradeTransactions.status, options.status))
    : participantCond;

  const rows = await db
    .select()
    .from(tradeTransactions)
    .where(whereClause)
    .orderBy(desc(tradeTransactions.createdAt), desc(tradeTransactions.id))
    .limit(limit);

  return assembleSummaryViews(db, rows, {
    personalAccountId: accountId,
    merchantIds,
  });
}

/**
 * 读取单笔交易完整详情与完成声明、状态事件历史（仅双方参与者可见；Editor 与第三方 403）。
 */
export async function getTradeTransactionDetail(
  db: Database,
  transactionPublicId: string,
  actorAccountId: number
): Promise<TradeTransactionDetailView> {
  const txRows = await db
    .select()
    .from(tradeTransactions)
    .where(eq(tradeTransactions.publicId, transactionPublicId))
    .limit(1);
  const row = txRows[0];
  if (!row) {
    throw new MarketplaceError("TRANSACTION_NOT_FOUND", 404, "对应交易记录不存在");
  }

  const actorSide = await resolveActorSideInTransaction(db, row, actorAccountId, {
    blockSuspendedMerchant: false,
  });
  const merchantIds = await listTradeAuthorizedMerchantIdsForAccount(db, actorAccountId);

  const isTerminal =
    row.status === "Completed" || row.status === "Cancelled" || row.status === "Expired";

  const [summaries, claimRows, eventRows, contactRows, progressRows] = await Promise.all([
    assembleSummaryViews(db, [row], {
      personalAccountId: actorAccountId,
      merchantIds,
    }),
    db
      .select()
      .from(tradeCompletionClaims)
      .where(eq(tradeCompletionClaims.transactionId, row.id))
      .orderBy(desc(tradeCompletionClaims.createdAt), desc(tradeCompletionClaims.id)),
    db
      .select()
      .from(tradeTransactionEvents)
      .where(eq(tradeTransactionEvents.transactionId, row.id))
      .orderBy(asc(tradeTransactionEvents.createdAt), asc(tradeTransactionEvents.id)),
    db
      .select()
      .from(tradeContactDisclosures)
      .where(eq(tradeContactDisclosures.transactionId, row.id))
      .orderBy(desc(tradeContactDisclosures.createdAt), desc(tradeContactDisclosures.id)),
    db
      .select()
      .from(tradeProgressUpdates)
      .where(eq(tradeProgressUpdates.transactionId, row.id))
      .orderBy(asc(tradeProgressUpdates.createdAt), asc(tradeProgressUpdates.id)),
  ]);

  const actorIds = new Set<number>();
  const extraParties: TradePartyRef[] = [];
  for (const c of claimRows) {
    actorIds.add(c.claimantActorAccountId);
    if (c.responderActorAccountId) actorIds.add(c.responderActorAccountId);
    extraParties.push({
      partyType: c.claimantPartyType as "member" | "merchant",
      partyId: c.claimantPartyId,
    });
    if (c.responderPartyType && c.responderPartyId) {
      extraParties.push({
        partyType: c.responderPartyType as "member" | "merchant",
        partyId: c.responderPartyId,
      });
    }
  }
  for (const e of eventRows) {
    if (e.actorAccountId) actorIds.add(e.actorAccountId);
  }
  for (const d of contactRows) {
    extraParties.push(
      { partyType: d.discloserPartyType as "member" | "merchant", partyId: d.discloserPartyId },
      { partyType: d.recipientPartyType as "member" | "merchant", partyId: d.recipientPartyId }
    );
  }
  for (const p of progressRows) {
    actorIds.add(p.authorActorAccountId);
    extraParties.push({
      partyType: p.authorPartyType as "member" | "merchant",
      partyId: p.authorPartyId,
    });
  }

  const [authorsMap, partyMap, buyerCtx, sellerCtx] = await Promise.all([
    actorIds.size > 0 ? getPublicAuthorsByIds(db, Array.from(actorIds)) : Promise.resolve(new Map()),
    resolveTradePartyDisplayMap(db, extraParties),
    row.buyerPartyType === "merchant"
      ? getMerchantSelfTradeCheckContext(db, row.buyerPartyId)
      : Promise.resolve(null),
    row.sellerPartyType === "merchant"
      ? getMerchantSelfTradeCheckContext(db, row.sellerPartyId)
      : Promise.resolve(null),
  ]);

  const suspendedSides: Array<"buyer" | "seller"> = [];
  if (buyerCtx?.operatingStatus === "suspended") suspendedSides.push("buyer");
  if (sellerCtx?.operatingStatus === "suspended") suspendedSides.push("seller");
  const merchantSuspensionNotice: MerchantSuspensionNoticeView | null =
    suspendedSides.length > 0
      ? {
          suspendedSides,
          message:
            "风险警示：本笔交易中有商家主体当前处于平台暂停（Suspended）状态。商家侧新增操作已冻结；未受处罚方仍可查阅历史记录、回应待决完成声明或在 InProgress 状态单方终止本笔记录。",
        }
      : null;

  const fallbackParty = (pt: "member" | "merchant", id: number): TradePartyDisplay => ({
    partyType: pt,
    partyId: id,
    publicId: "",
    displayName: `${pt}#${id}`,
    slug: null,
  });

  const claims: TradeCompletionClaimView[] = claimRows.map((c) => {
    const cParty: TradePartyRef = {
      partyType: c.claimantPartyType as "member" | "merchant",
      partyId: c.claimantPartyId,
    };
    const rParty: TradePartyRef | null =
      c.responderPartyType && c.responderPartyId
        ? {
            partyType: c.responderPartyType as "member" | "merchant",
            partyId: c.responderPartyId,
          }
        : null;
    const claimantActor = authorsMap.get(c.claimantActorAccountId);
    const responderActor = c.responderActorAccountId
      ? authorsMap.get(c.responderActorAccountId)
      : null;
    return {
      publicId: c.publicId,
      claimantParty: partyMap.get(partyKey(cParty)) ?? fallbackParty(cParty.partyType, cParty.partyId),
      claimantActorPublicId: claimantActor?.publicId ?? null,
      claimantActorUsername: claimantActor?.username ?? null,
      note: c.note,
      status: c.status as CompletionClaimStatus,
      expiresAt: c.expiresAt.toISOString(),
      respondedAt: c.respondedAt ? c.respondedAt.toISOString() : null,
      responderParty: rParty
        ? (partyMap.get(partyKey(rParty)) ?? fallbackParty(rParty.partyType, rParty.partyId))
        : null,
      responderActorUsername: responderActor?.username ?? null,
      responseReason: c.responseReason,
      createdAt: c.createdAt.toISOString(),
    };
  });

  const activePendingClaim = claims.find((c) => c.status === "Pending") ?? null;

  const contactDisclosures: TradeContactDisclosureView[] = contactRows.map((d) => {
    const discloserParty: TradePartyRef = {
      partyType: d.discloserPartyType as "member" | "merchant",
      partyId: d.discloserPartyId,
    };
    const recipientParty: TradePartyRef = {
      partyType: d.recipientPartyType as "member" | "merchant",
      partyId: d.recipientPartyId,
    };
    const ch = d.channelType as TradeContactChannel;
    const isRevoked = d.revokedAt !== null;
    // 铁律：交易终态或已撤回后严禁向任何前端/API 返回联系方式明文！
    const hidePlaintext = isTerminal || isRevoked;
    return {
      publicId: d.publicId,
      discloserParty:
        partyMap.get(partyKey(discloserParty)) ??
        fallbackParty(discloserParty.partyType, discloserParty.partyId),
      recipientParty:
        partyMap.get(partyKey(recipientParty)) ??
        fallbackParty(recipientParty.partyType, recipientParty.partyId),
      channelType: ch,
      channelTypeLabel: CONTACT_CHANNEL_LABELS[ch] ?? ch,
      contactValue: hidePlaintext ? null : d.contactValue,
      note: hidePlaintext ? "" : d.note,
      revoked: isRevoked,
      revokedAt: d.revokedAt ? d.revokedAt.toISOString() : null,
      hiddenByTerminalStatus: isTerminal,
      createdAt: d.createdAt.toISOString(),
    };
  });

  const progressUpdates: TradeProgressUpdateView[] = progressRows.map((p) => {
    const authorParty: TradePartyRef = {
      partyType: p.authorPartyType as "member" | "merchant",
      partyId: p.authorPartyId,
    };
    const a = authorsMap.get(p.authorActorAccountId);
    return {
      publicId: p.publicId,
      authorParty:
        partyMap.get(partyKey(authorParty)) ??
        fallbackParty(authorParty.partyType, authorParty.partyId),
      authorUsername: a?.username ?? null,
      body: p.body,
      selfReportedDisclaimer: PROGRESS_SELF_REPORTED_DISCLAIMER,
      createdAt: p.createdAt.toISOString(),
    };
  });

  return {
    ...summaries[0]!,
    viewerRole: actorSide.side,
    disclaimerText: TRANSACTION_DISCLAIMER_TEXT,
    activePendingClaim,
    claims,
    events: eventRows.map((e) => {
      const a = e.actorAccountId ? authorsMap.get(e.actorAccountId) : null;
      return {
        id: e.id,
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        eventType: e.eventType,
        actorPartyType: e.actorPartyType,
        actorPartyId: e.actorPartyId,
        actorUsername: a?.username ?? null,
        reason: e.reason,
        createdAt: e.createdAt.toISOString(),
      };
    }),
    contactsHiddenByTerminalStatus: isTerminal,
    contactDisclosures,
    progressUpdates,
    merchantSuspensionNotice,
  };
}

/**
 * 发起完成声明：InProgress -> CompletionPending，刷新 lastMeaningfulActivityAt，发送 #34 给对方主体。
 */
export async function claimTransactionCompletion(
  deps: TransactionDeps,
  input: {
    transactionPublicId: string;
    actorAccountId: number;
    note?: string;
  }
): Promise<TradeTransactionDetailView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const env = getEnv();
  const appUrl = getAppUrl(deps);
  const confirmHours = deps.completionConfirmHours ?? env.TRADE_COMPLETION_CONFIRM_HOURS;
  const noteText = (input.note ?? "").trim().slice(0, 500);

  try {
    await withPublicIdCollisionRetry(async (claimPublicId) => {
      try {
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
              `交易当前处于 ${row.status} 状态，仅 InProgress 状态可发起完成声明`
            );
          }

          const expiresAt = new Date(now.getTime() + confirmHours * 3600_000);
          const insertedClaims = await tx
            .insert(tradeCompletionClaims)
            .values({
              publicId: claimPublicId,
              transactionId: row.id,
              claimantPartyType: actorSide.party.partyType,
              claimantPartyId: actorSide.party.partyId,
              claimantActorAccountId: input.actorAccountId,
              note: noteText,
              status: "Pending",
              expiresAt,
              createdAt: now,
              updatedAt: now,
            })
            .returning();
          const claim = insertedClaims[0]!;

          await tx
            .update(tradeTransactions)
            .set({
              status: "CompletionPending",
              lastMeaningfulActivityAt: now,
              updatedAt: now,
            })
            .where(and(eq(tradeTransactions.id, row.id), eq(tradeTransactions.status, "InProgress")));

          await tx.insert(tradeTransactionEvents).values({
            transactionId: row.id,
            fromStatus: "InProgress",
            toStatus: "CompletionPending",
            eventType: "completion_claimed",
            actorAccountId: input.actorAccountId,
            actorPartyType: actorSide.party.partyType,
            actorPartyId: actorSide.party.partyId,
            reason: noteText || "COMPLETION_CLAIMED",
            claimId: claim.id,
            createdAt: now,
          });

          const [partyMap, counterpartyRecipients] = await Promise.all([
            resolveTradePartyDisplayMap(deps.db, [actorSide.party]),
            resolvePartyNotificationAccountIds(deps.db, actorSide.counterparty),
          ]);
          const claimantDisplay =
            partyMap.get(partyKey(actorSide.party))?.displayName ?? `${actorSide.party.partyType}#${actorSide.party.partyId}`;
          const transactionUrl = `${appUrl}/transactions/${encodeURIComponent(row.publicId)}`;

          await enqueueTransactionEmails(tx, deps.db, clock, {
            eventType: "marketplace.completion.claimed.v1",
            idempotencyPrefix: `tx_completion_claimed:${claim.id}`,
            recipientAccountIds: counterpartyRecipients,
            variablesBuilder: ({ locale, timeZone }) => ({
              transactionPublicId: row.publicId,
              claimantPartyDisplayName: claimantDisplay,
              confirmDeadlineFormatted: formatDateTimeInZone(expiresAt, { locale, timeZone }),
              transactionUrl,
            }),
          });
        });
      } catch (err) {
        const pgInfo = extractPgCodeAndConstraint(err);
        if (pgInfo.code === "23505" && pgInfo.constraint === "trade_completion_claims_pending_tx_uq") {
          throw new MarketplaceError(
            "COMPLETION_CLAIM_ALREADY_PENDING",
            409,
            "该交易当前已有待处理的完成声明，请勿重复发起"
          );
        }
        throw err;
      }
    });

    const detail = await getTradeTransactionDetail(deps.db, input.transactionPublicId, input.actorAccountId);
    await publishTradeRealtimeEvent(
      [detail.buyer, detail.seller],
      "trade.transaction_updated",
      {
        action: "completion_claimed",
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
 * 对方主体明确确认完成：CompletionPending -> Completed（终态不可逆）；
 * 严禁声明方自己确认，严禁同一 Actor Member 代表双方完成双向确认（403 SAME_ACTOR_DOUBLE_CONFIRM_FORBIDDEN）。
 */
export async function confirmTransactionCompletion(
  deps: TransactionDeps,
  input: {
    transactionPublicId: string;
    claimPublicId: string;
    actorAccountId: number;
  }
): Promise<TradeTransactionDetailView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getAppUrl(deps);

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

      if (row.status !== "CompletionPending") {
        throw new MarketplaceError(
          "INVALID_TRANSACTION_STATUS",
          409,
          `交易当前处于 ${row.status} 状态，无法确认完成`
        );
      }

      const lockedClaims = await tx
        .select()
        .from(tradeCompletionClaims)
        .where(
          and(
            eq(tradeCompletionClaims.transactionId, row.id),
            eq(tradeCompletionClaims.publicId, input.claimPublicId)
          )
        )
        .for("update")
        .limit(1);
      const claim = lockedClaims[0];
      if (!claim) {
        throw new MarketplaceError("COMPLETION_CLAIM_NOT_FOUND", 404, "完成声明记录不存在");
      }
      if (claim.status !== "Pending") {
        throw new MarketplaceError(
          "COMPLETION_CLAIM_ALREADY_DECIDED",
          409,
          `该完成声明当前已处于 ${claim.status} 状态`
        );
      }
      if (claim.expiresAt.getTime() <= now.getTime()) {
        throw new MarketplaceError(
          "COMPLETION_CLAIM_EXPIRED",
          409,
          "该完成声明已超过确认有效期，将退回 InProgress"
        );
      }

      // 1. 铁律：严禁同一 Actor Member 代表交易双方双向确认
      if (claim.claimantActorAccountId === input.actorAccountId) {
        throw new MarketplaceError(
          "SAME_ACTOR_DOUBLE_CONFIRM_FORBIDDEN",
          403,
          "禁止同一操作人账号同时发起完成声明并代表对方确认完成"
        );
      }

      const buyerParty: TradePartyRef = {
        partyType: row.buyerPartyType as "member" | "merchant",
        partyId: row.buyerPartyId,
      };
      const sellerParty: TradePartyRef = {
        partyType: row.sellerPartyType as "member" | "merchant",
        partyId: row.sellerPartyId,
      };
      const claimantParty: TradePartyRef = {
        partyType: claim.claimantPartyType as "member" | "merchant",
        partyId: claim.claimantPartyId,
      };
      const expectedResponderParty = isSameTradeParty(claimantParty, buyerParty)
        ? sellerParty
        : buyerParty;
      const expectedSide = isSameTradeParty(expectedResponderParty, buyerParty)
        ? "buyer"
        : "seller";

      // 2. 校验操作人必须有权代表“另一主体”，且该主体若为商家未处 Suspended
      const actorSide = await resolveActorSideInTransaction(deps.db, row, input.actorAccountId, {
        preferredSide: expectedSide,
        blockSuspendedMerchant: true,
      });
      if (!isSameTradeParty(actorSide.party, expectedResponderParty)) {
        throw new MarketplaceError(
          "COUNTERPARTY_CONFIRMATION_REQUIRED",
          403,
          "完成声明必须由另一交易主体确认，声明方不得自行确认"
        );
      }

      const updatedClaim = await tx
        .update(tradeCompletionClaims)
        .set({
          status: "Confirmed",
          respondedAt: now,
          responderPartyType: actorSide.party.partyType,
          responderPartyId: actorSide.party.partyId,
          responderActorAccountId: input.actorAccountId,
          responseReason: "CONFIRMED",
          updatedAt: now,
        })
        .where(
          and(
            eq(tradeCompletionClaims.id, claim.id),
            eq(tradeCompletionClaims.status, "Pending")
          )
        )
        .returning({ id: tradeCompletionClaims.id });
      if (updatedClaim.length === 0) {
        throw new MarketplaceError("COMPLETION_CLAIM_ALREADY_DECIDED", 409, "完成声明状态已变更");
      }

      await tx
        .update(tradeTransactions)
        .set({
          status: "Completed",
          completedAt: now,
          lastMeaningfulActivityAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(tradeTransactions.id, row.id),
            eq(tradeTransactions.status, "CompletionPending")
          )
        );

      await tx.insert(tradeTransactionEvents).values({
        transactionId: row.id,
        fromStatus: "CompletionPending",
        toStatus: "Completed",
        eventType: "completion_confirmed",
        actorAccountId: input.actorAccountId,
        actorPartyType: actorSide.party.partyType,
        actorPartyId: actorSide.party.partyId,
        reason: "MUTUAL_COMPLETION_CONFIRMED",
        claimId: claim.id,
        createdAt: now,
      });

      const [buyerRecipients, sellerRecipients] = await Promise.all([
        resolvePartyNotificationAccountIds(deps.db, buyerParty),
        resolvePartyNotificationAccountIds(deps.db, sellerParty),
      ]);
      const transactionUrl = `${appUrl}/transactions/${encodeURIComponent(row.publicId)}`;

      await enqueueTransactionEmails(tx, deps.db, clock, {
        eventType: "marketplace.transaction.completed.v1",
        idempotencyPrefix: `tx_completed:${row.id}`,
        recipientAccountIds: [...buyerRecipients, ...sellerRecipients, claim.claimantActorAccountId],
        variablesBuilder: ({ locale, timeZone }) => ({
          transactionPublicId: row.publicId,
          completedAtFormatted: formatDateTimeInZone(now, { locale, timeZone }),
          transactionUrl,
        }),
      });

      const reviewWindowDays = getEnv().TRADE_REVIEW_WINDOW_DAYS;
      const reviewDeadline = new Date(now.getTime() + reviewWindowDays * 24 * 60 * 60 * 1000);
      await enqueueTransactionEmails(tx, deps.db, clock, {
        eventType: "marketplace.review.invited.v1",
        idempotencyPrefix: `tx_review_invited:${row.id}`,
        recipientAccountIds: [...buyerRecipients, ...sellerRecipients, claim.claimantActorAccountId],
        variablesBuilder: ({ locale, timeZone }) => ({
          transactionPublicId: row.publicId,
          reviewDeadlineFormatted: formatDateTimeInZone(reviewDeadline, { locale, timeZone }),
          reviewUrl: transactionUrl,
        }),
      });
    });

    const detail = await getTradeTransactionDetail(deps.db, input.transactionPublicId, input.actorAccountId);
    await publishTradeRealtimeEvent(
      [detail.buyer, detail.seller],
      "trade.transaction_updated",
      {
        action: "completion_confirmed",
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
 * 原声明方主动撤回完成声明：CompletionPending -> InProgress，刷新 lastMeaningfulActivityAt，发送 #35。
 */
export async function withdrawCompletionClaim(
  deps: TransactionDeps,
  input: {
    transactionPublicId: string;
    claimPublicId: string;
    actorAccountId: number;
    reason?: string;
  }
): Promise<TradeTransactionDetailView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getAppUrl(deps);
  const reasonText = (input.reason ?? "").trim().slice(0, 500) || "声明方主动撤回完成确认";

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
      if (row.status !== "CompletionPending") {
        throw new MarketplaceError(
          "INVALID_TRANSACTION_STATUS",
          409,
          "仅 CompletionPending 状态可撤回完成声明"
        );
      }

      const lockedClaims = await tx
        .select()
        .from(tradeCompletionClaims)
        .where(
          and(
            eq(tradeCompletionClaims.transactionId, row.id),
            eq(tradeCompletionClaims.publicId, input.claimPublicId)
          )
        )
        .for("update")
        .limit(1);
      const claim = lockedClaims[0];
      if (!claim) {
        throw new MarketplaceError("COMPLETION_CLAIM_NOT_FOUND", 404, "完成声明记录不存在");
      }
      if (claim.status !== "Pending") {
        throw new MarketplaceError("COMPLETION_CLAIM_ALREADY_DECIDED", 409, "完成声明状态已变更");
      }

      const claimantParty: TradePartyRef = {
        partyType: claim.claimantPartyType as "member" | "merchant",
        partyId: claim.claimantPartyId,
      };
      const buyerParty: TradePartyRef = {
        partyType: row.buyerPartyType as "member" | "merchant",
        partyId: row.buyerPartyId,
      };
      const sellerParty: TradePartyRef = {
        partyType: row.sellerPartyType as "member" | "merchant",
        partyId: row.sellerPartyId,
      };
      const claimantSide = isSameTradeParty(claimantParty, buyerParty) ? "buyer" : "seller";
      const counterparty = claimantSide === "buyer" ? sellerParty : buyerParty;

      const actorSide = await resolveActorSideInTransaction(deps.db, row, input.actorAccountId, {
        preferredSide: claimantSide,
        blockSuspendedMerchant: true,
      });
      if (!isSameTradeParty(actorSide.party, claimantParty)) {
        throw new MarketplaceError(
          "FORBIDDEN",
          403,
          "仅发起完成声明的一方主体或其有效授权成员可撤回"
        );
      }

      const updClaim = await tx
        .update(tradeCompletionClaims)
        .set({
          status: "Withdrawn",
          respondedAt: now,
          responderPartyType: actorSide.party.partyType,
          responderPartyId: actorSide.party.partyId,
          responderActorAccountId: input.actorAccountId,
          responseReason: reasonText,
          updatedAt: now,
        })
        .where(
          and(
            eq(tradeCompletionClaims.id, claim.id),
            eq(tradeCompletionClaims.status, "Pending")
          )
        )
        .returning({ id: tradeCompletionClaims.id });
      if (updClaim.length === 0) {
        throw new MarketplaceError("COMPLETION_CLAIM_ALREADY_DECIDED", 409, "完成声明状态已变更");
      }

      await tx
        .update(tradeTransactions)
        .set({
          status: "InProgress",
          lastMeaningfulActivityAt: now,
          updatedAt: now,
        })
        .where(eq(tradeTransactions.id, row.id));

      await tx.insert(tradeTransactionEvents).values({
        transactionId: row.id,
        fromStatus: "CompletionPending",
        toStatus: "InProgress",
        eventType: "completion_withdrawn",
        actorAccountId: input.actorAccountId,
        actorPartyType: actorSide.party.partyType,
        actorPartyId: actorSide.party.partyId,
        reason: reasonText,
        claimId: claim.id,
        createdAt: now,
      });

      const [partyMap, counterpartyRecipients] = await Promise.all([
        resolveTradePartyDisplayMap(deps.db, [claimantParty]),
        resolvePartyNotificationAccountIds(deps.db, counterparty),
      ]);
      const claimantDisplay =
        partyMap.get(partyKey(claimantParty))?.displayName ?? `${claimantParty.partyType}#${claimantParty.partyId}`;
      const transactionUrl = `${appUrl}/transactions/${encodeURIComponent(row.publicId)}`;

      await enqueueTransactionEmails(tx, deps.db, clock, {
        eventType: "marketplace.completion.withdrawn.v1",
        idempotencyPrefix: `tx_completion_withdrawn:${claim.id}`,
        recipientAccountIds: counterpartyRecipients,
        variablesBuilder: () => ({
          transactionPublicId: row.publicId,
          claimantPartyDisplayName: claimantDisplay,
          transactionUrl,
        }),
      });
    });

    const detail = await getTradeTransactionDetail(deps.db, input.transactionPublicId, input.actorAccountId);
    await publishTradeRealtimeEvent(
      [detail.buyer, detail.seller],
      "trade.transaction_updated",
      {
        action: "completion_withdrawn",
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
 * 对方主体退回完成声明继续交易（必填退回原因）：CompletionPending -> InProgress，刷新 lastMeaningfulActivityAt，发送 #36。
 */
export async function rejectCompletionClaim(
  deps: TransactionDeps,
  input: {
    transactionPublicId: string;
    claimPublicId: string;
    actorAccountId: number;
    reason: string;
  }
): Promise<TradeTransactionDetailView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getAppUrl(deps);
  const reasonText = input.reason.trim();
  if (reasonText.length < 2) {
    throw new MarketplaceError(
      "REASON_REQUIRED",
      400,
      "退回继续交易必须填写明确说明（至少 2 个字符）"
    );
  }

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
      if (row.status !== "CompletionPending") {
        throw new MarketplaceError(
          "INVALID_TRANSACTION_STATUS",
          409,
          "仅 CompletionPending 状态可退回继续交易"
        );
      }

      const lockedClaims = await tx
        .select()
        .from(tradeCompletionClaims)
        .where(
          and(
            eq(tradeCompletionClaims.transactionId, row.id),
            eq(tradeCompletionClaims.publicId, input.claimPublicId)
          )
        )
        .for("update")
        .limit(1);
      const claim = lockedClaims[0];
      if (!claim) {
        throw new MarketplaceError("COMPLETION_CLAIM_NOT_FOUND", 404, "完成声明记录不存在");
      }
      if (claim.status !== "Pending") {
        throw new MarketplaceError("COMPLETION_CLAIM_ALREADY_DECIDED", 409, "完成声明状态已变更");
      }

      const buyerParty: TradePartyRef = {
        partyType: row.buyerPartyType as "member" | "merchant",
        partyId: row.buyerPartyId,
      };
      const sellerParty: TradePartyRef = {
        partyType: row.sellerPartyType as "member" | "merchant",
        partyId: row.sellerPartyId,
      };
      const claimantParty: TradePartyRef = {
        partyType: claim.claimantPartyType as "member" | "merchant",
        partyId: claim.claimantPartyId,
      };
      const responderParty = isSameTradeParty(claimantParty, buyerParty)
        ? sellerParty
        : buyerParty;
      const responderSide = isSameTradeParty(responderParty, buyerParty) ? "buyer" : "seller";

      const actorSide = await resolveActorSideInTransaction(deps.db, row, input.actorAccountId, {
        preferredSide: responderSide,
        blockSuspendedMerchant: true,
      });
      if (!isSameTradeParty(actorSide.party, responderParty)) {
        throw new MarketplaceError("FORBIDDEN", 403, "仅另一交易主体可选择退回继续交易");
      }

      const updClaim = await tx
        .update(tradeCompletionClaims)
        .set({
          status: "Rejected",
          respondedAt: now,
          responderPartyType: actorSide.party.partyType,
          responderPartyId: actorSide.party.partyId,
          responderActorAccountId: input.actorAccountId,
          responseReason: reasonText.slice(0, 500),
          updatedAt: now,
        })
        .where(
          and(
            eq(tradeCompletionClaims.id, claim.id),
            eq(tradeCompletionClaims.status, "Pending")
          )
        )
        .returning({ id: tradeCompletionClaims.id });
      if (updClaim.length === 0) {
        throw new MarketplaceError("COMPLETION_CLAIM_ALREADY_DECIDED", 409, "完成声明状态已变更");
      }

      await tx
        .update(tradeTransactions)
        .set({
          status: "InProgress",
          lastMeaningfulActivityAt: now,
          updatedAt: now,
        })
        .where(eq(tradeTransactions.id, row.id));

      await tx.insert(tradeTransactionEvents).values({
        transactionId: row.id,
        fromStatus: "CompletionPending",
        toStatus: "InProgress",
        eventType: "completion_rejected",
        actorAccountId: input.actorAccountId,
        actorPartyType: actorSide.party.partyType,
        actorPartyId: actorSide.party.partyId,
        reason: reasonText.slice(0, 500),
        claimId: claim.id,
        createdAt: now,
      });

      const [partyMap, claimantRecipients] = await Promise.all([
        resolveTradePartyDisplayMap(deps.db, [actorSide.party]),
        resolvePartyNotificationAccountIds(deps.db, claimantParty, claim.claimantActorAccountId),
      ]);
      const responderDisplay =
        partyMap.get(partyKey(actorSide.party))?.displayName ?? `${actorSide.party.partyType}#${actorSide.party.partyId}`;
      const transactionUrl = `${appUrl}/transactions/${encodeURIComponent(row.publicId)}`;

      await enqueueTransactionEmails(tx, deps.db, clock, {
        eventType: "marketplace.completion.rejected.v1",
        idempotencyPrefix: `tx_completion_rejected:${claim.id}`,
        recipientAccountIds: claimantRecipients,
        variablesBuilder: () => ({
          transactionPublicId: row.publicId,
          responderPartyDisplayName: responderDisplay,
          transactionUrl,
        }),
      });
    });

    const detail = await getTradeTransactionDetail(deps.db, input.transactionPublicId, input.actorAccountId);
    await publishTradeRealtimeEvent(
      [detail.buyer, detail.seller],
      "trade.transaction_updated",
      {
        action: "completion_rejected",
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
 * 任一方主动单方终止记录（仅 InProgress -> Cancelled）：
 * - CompletionPending 严格禁止直跳 Cancelled（409 COMPLETION_PENDING_CANNOT_CANCEL）；
 * - 必填终止原因；
 * - 明确记录并发送通知指明终止发起方（买方/卖方），绝不表述为双方协商解除；
 * - 即使对手方商家已 Suspended，非 Suspended 对手方仍保留单方终止权。
 */
export async function cancelTradeTransaction(
  deps: TransactionDeps,
  input: {
    transactionPublicId: string;
    actorAccountId: number;
    reason: string;
  }
): Promise<TradeTransactionDetailView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getAppUrl(deps);
  const reasonText = input.reason.trim();
  if (reasonText.length < 2) {
    throw new MarketplaceError(
      "REASON_REQUIRED",
      400,
      "终止交易记录必须填写明确原因（至少 2 个字符）"
    );
  }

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

      const actorSide = await resolveActorSideInTransaction(deps.db, row, input.actorAccountId, {
        blockSuspendedMerchant: true,
      });

      if (row.status === "CompletionPending") {
        throw new MarketplaceError(
          "COMPLETION_PENDING_CANNOT_CANCEL",
          409,
          "当前存在待确认的完成声明（CompletionPending），须先由声明方撤回、对方退回或等待确认超时退回 InProgress 后才能终止记录"
        );
      }

      if (row.status !== "InProgress") {
        throw new MarketplaceError(
          "INVALID_TRANSACTION_STATUS",
          409,
          `交易当前已处于 ${row.status} 状态，不可再终止`
        );
      }

      const updated = await tx
        .update(tradeTransactions)
        .set({
          status: "Cancelled",
          cancelledAt: now,
          cancelledByPartyType: actorSide.party.partyType,
          cancelledByPartyId: actorSide.party.partyId,
          cancelledByAccountId: input.actorAccountId,
          cancelReason: reasonText.slice(0, 500),
          updatedAt: now,
        })
        .where(and(eq(tradeTransactions.id, row.id), eq(tradeTransactions.status, "InProgress")))
        .returning({ id: tradeTransactions.id });
      if (updated.length === 0) {
        throw new MarketplaceError("INVALID_TRANSACTION_STATUS", 409, "交易状态已变更");
      }

      await tx.insert(tradeTransactionEvents).values({
        transactionId: row.id,
        fromStatus: "InProgress",
        toStatus: "Cancelled",
        eventType: "cancelled",
        actorAccountId: input.actorAccountId,
        actorPartyType: actorSide.party.partyType,
        actorPartyId: actorSide.party.partyId,
        reason: reasonText.slice(0, 500),
        createdAt: now,
      });

      const cancelledByRoleLabel = actorSide.side === "buyer" ? "买方" : "卖方";
      const counterpartyRecipients = await resolvePartyNotificationAccountIds(
        deps.db,
        actorSide.counterparty
      );
      const transactionUrl = `${appUrl}/transactions/${encodeURIComponent(row.publicId)}`;

      await enqueueTransactionEmails(tx, deps.db, clock, {
        eventType: "marketplace.transaction.cancelled.v1",
        idempotencyPrefix: `tx_cancelled:${row.id}`,
        recipientAccountIds: counterpartyRecipients,
        variablesBuilder: () => ({
          transactionPublicId: row.publicId,
          cancelledByRoleLabel,
          transactionUrl,
        }),
      });
    });

    const detail = await getTradeTransactionDetail(deps.db, input.transactionPublicId, input.actorAccountId);
    await publishTradeRealtimeEvent(
      [detail.buyer, detail.seller],
      "trade.transaction_updated",
      {
        action: "cancelled",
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
 * Worker 定时扫描到期 Pending 完成声明（CompletionPending -> InProgress）：
 * - 按 `trade_transactions (FOR UPDATE SKIP LOCKED) -> trade_completion_claims` 单调锁序防死锁；
 * - **绝不推定完成**；
 * - **严禁刷新 `last_meaningful_activity_at`**（否则会变相无限延续交易无活动过期期限）；
 * - 投递 #37 邮件通知双方。
 */
export async function timeoutCompletionClaims(
  deps: Pick<TransactionDeps, "db" | "clock" | "appUrl">,
  options: { batchSize?: number } = {}
): Promise<{ scannedCount: number; timedOutCount: number }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const appUrl = getAppUrl(deps);
  const batchSize = Math.min(200, Math.max(10, options.batchSize ?? 100));

  const candidates = await deps.db
    .select({
      claimId: tradeCompletionClaims.id,
      transactionId: tradeCompletionClaims.transactionId,
    })
    .from(tradeCompletionClaims)
    .where(
      and(
        eq(tradeCompletionClaims.status, "Pending"),
        lte(tradeCompletionClaims.expiresAt, now)
      )
    )
    .limit(batchSize);

  let scannedCount = 0;
  let timedOutCount = 0;

  for (const cand of candidates) {
    scannedCount += 1;
    const processed = await deps.db.transaction(async (tx) => {
      // 严守单调锁序：先锁 trade_transactions (SKIP LOCKED)，再锁 trade_completion_claims
      const lockedTxs = await tx
        .select()
        .from(tradeTransactions)
        .where(eq(tradeTransactions.id, cand.transactionId))
        .for("update", { skipLocked: true })
        .limit(1);
      const row = lockedTxs[0];
      if (!row || row.status !== "CompletionPending") return false;

      const lockedClaims = await tx
        .select()
        .from(tradeCompletionClaims)
        .where(eq(tradeCompletionClaims.id, cand.claimId))
        .for("update")
        .limit(1);
      const claim = lockedClaims[0];
      if (!claim || claim.status !== "Pending" || claim.expiresAt.getTime() > now.getTime()) {
        return false;
      }

      const updClaim = await tx
        .update(tradeCompletionClaims)
        .set({
          status: "TimedOut",
          respondedAt: now,
          responseReason: "AUTO_TIMED_OUT",
          updatedAt: now,
        })
        .where(
          and(
            eq(tradeCompletionClaims.id, claim.id),
            eq(tradeCompletionClaims.status, "Pending")
          )
        )
        .returning({ id: tradeCompletionClaims.id });
      if (updClaim.length === 0) return false;

      // 绝不修改 last_meaningful_activity_at，仅恢复状态与 updated_at
      await tx
        .update(tradeTransactions)
        .set({
          status: "InProgress",
          updatedAt: now,
        })
        .where(
          and(
            eq(tradeTransactions.id, row.id),
            eq(tradeTransactions.status, "CompletionPending")
          )
        );

      await tx.insert(tradeTransactionEvents).values({
        transactionId: row.id,
        fromStatus: "CompletionPending",
        toStatus: "InProgress",
        eventType: "completion_timed_out",
        actorAccountId: null,
        actorPartyType: null,
        actorPartyId: null,
        reason: "COMPLETION_CONFIRMATION_TIMED_OUT",
        claimId: claim.id,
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
        eventType: "marketplace.completion.timed_out.v1",
        idempotencyPrefix: `tx_completion_timed_out:${claim.id}`,
        recipientAccountIds: [...buyerRecipients, ...sellerRecipients, claim.claimantActorAccountId],
        variablesBuilder: ({ locale, timeZone }) => ({
          transactionPublicId: row.publicId,
          timedOutAtFormatted: formatDateTimeInZone(now, { locale, timeZone }),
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
      timedOutCount += 1;
      await publishTradeRealtimeEvent(
        [processed.buyerParty, processed.sellerParty],
        "trade.transaction_updated",
        {
          action: "completion_timed_out",
          transactionPublicId: processed.publicId,
          status: "InProgress",
        }
      );
    }
  }

  return { scannedCount, timedOutCount };
}

export interface TransactionReportTargetContext {
  transactionId: number;
  transactionPublicId: string;
  topicPublicId: string;
  status: TradeTransactionStatus;
  reporterSide: "buyer" | "seller";
  buyerParty: TradePartyRef;
  sellerParty: TradePartyRef;
  relatedMerchantPublicId: string | null;
}

/**
 * 交易异常举报前权限与关联信息校验（全五态适用）：
 * - 仅该笔交易买方/卖方主体或其有效授权 Owner / Trade Manager 可举报（Editor 与外部账号返回 403）；
 * - 允许被暂停商家（Suspended）交易的未受限参与方正常举报，绝不触碰或改变 trade_transactions.status。
 */
export async function assertActorCanReportTransaction(
  db: Database,
  input: {
    transactionPublicId: string;
    actorAccountId: number;
  }
): Promise<TransactionReportTargetContext> {
  const rows = await db
    .select()
    .from(tradeTransactions)
    .where(eq(tradeTransactions.publicId, input.transactionPublicId.trim()))
    .limit(1);
  const row = rows[0];
  if (!row) {
    throw new MarketplaceError("TRANSACTION_NOT_FOUND", 404, "对应交易记录不存在");
  }

  const sideInfo = await resolveActorSideInTransaction(db, row, input.actorAccountId, {
    blockSuspendedMerchant: false,
  });

  const buyerParty: TradePartyRef = {
    partyType: row.buyerPartyType as "member" | "merchant",
    partyId: row.buyerPartyId,
  };
  const sellerParty: TradePartyRef = {
    partyType: row.sellerPartyType as "member" | "merchant",
    partyId: row.sellerPartyId,
  };

  let relatedMerchantPublicId: string | null = null;
  const preferredMerchantParty =
    sideInfo.counterparty.partyType === "merchant"
      ? sideInfo.counterparty
      : sideInfo.party.partyType === "merchant"
        ? sideInfo.party
        : null;
  if (preferredMerchantParty) {
    const map = await resolveTradePartyDisplayMap(db, [preferredMerchantParty]);
    const display = map.get(partyKey(preferredMerchantParty));
    relatedMerchantPublicId = display?.publicId || null;
  }

  return {
    transactionId: row.id,
    transactionPublicId: row.publicId,
    topicPublicId: row.topicPublicId,
    status: row.status as TradeTransactionStatus,
    reporterSide: sideInfo.side,
    buyerParty,
    sellerParty,
    relatedMerchantPublicId,
  };
}

/**
 * 供 Moderation 工作人员（非普通用户）核查涉事交易上下文（绝不暴露联系方式明文，绝不修改交易状态）。
 */
export async function getTransactionModerationTargetContext(
  db: Database,
  transactionPublicId: string
): Promise<{
  transactionPublicId: string;
  topicPublicId: string;
  status: TradeTransactionStatus;
  buyerParty: TradePartyRef;
  sellerParty: TradePartyRef;
  buyerNotificationAccountIds: number[];
  sellerNotificationAccountIds: number[];
  relatedMerchantPublicId: string | null;
} | null> {
  const rows = await db
    .select()
    .from(tradeTransactions)
    .where(eq(tradeTransactions.publicId, transactionPublicId.trim()))
    .limit(1);
  const row = rows[0];
  if (!row) return null;

  const buyerParty: TradePartyRef = {
    partyType: row.buyerPartyType as "member" | "merchant",
    partyId: row.buyerPartyId,
  };
  const sellerParty: TradePartyRef = {
    partyType: row.sellerPartyType as "member" | "merchant",
    partyId: row.sellerPartyId,
  };

  const [partyMap, buyerNotificationAccountIds, sellerNotificationAccountIds] =
    await Promise.all([
      resolveTradePartyDisplayMap(db, [buyerParty, sellerParty]),
      resolvePartyNotificationAccountIds(db, buyerParty),
      resolvePartyNotificationAccountIds(db, sellerParty),
    ]);

  const merchantDisplay =
    sellerParty.partyType === "merchant"
      ? partyMap.get(partyKey(sellerParty))
      : buyerParty.partyType === "merchant"
        ? partyMap.get(partyKey(buyerParty))
        : undefined;

  return {
    transactionPublicId: row.publicId,
    topicPublicId: row.topicPublicId,
    status: row.status as TradeTransactionStatus,
    buyerParty,
    sellerParty,
    buyerNotificationAccountIds,
    sellerNotificationAccountIds,
    relatedMerchantPublicId: merchantDisplay?.publicId || null,
  };
}
