import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const MARKETPLACE_MODULE_NAME = "marketplace" as const;

/**
 * 轻量交易意向聚合表（V2-T12）：
 * - 与 `trade_transactions` 严格分离，Pending 状态不进入正式交易统计；
 * - 强制以实际 `Trade Party`（member/merchant）而非操作成员 `Actor Member` 建立部分唯一约束，
 *   从数据库层封堵企业多员工并发绕过单主体重复意向；
 * - `transaction_id` 唯一约束防止任何并发路径下同一意向多次建单。
 */
export const tradeIntents = pgTable(
  "trade_intents",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    tradeTopicId: integer("trade_topic_id").notNull(),
    topicPublicId: varchar("topic_public_id", { length: 12 }).notNull(),
    tradeKind: varchar("trade_kind", { length: 16 }).notNull(),
    posterPartyType: varchar("poster_party_type", { length: 16 }).notNull(),
    posterPartyId: integer("poster_party_id").notNull(),
    posterAccountId: integer("poster_account_id").notNull(),
    requesterPartyType: varchar("requester_party_type", { length: 16 }).notNull(),
    requesterPartyId: integer("requester_party_id").notNull(),
    requesterActorAccountId: integer("requester_actor_account_id").notNull(),
    buyerPartyType: varchar("buyer_party_type", { length: 16 }).notNull(),
    buyerPartyId: integer("buyer_party_id").notNull(),
    sellerPartyType: varchar("seller_party_type", { length: 16 }).notNull(),
    sellerPartyId: integer("seller_party_id").notNull(),
    note: text("note").notNull().default(""),
    status: varchar("status", { length: 24 }).notNull().default("Pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedByAccountId: integer("decided_by_account_id"),
    decisionReason: text("decision_reason").notNull().default(""),
    transactionId: integer("transaction_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("trade_intents_pending_party_uq")
      .on(table.tradeTopicId, table.requesterPartyType, table.requesterPartyId)
      .where(sql`${table.status} = 'Pending'`),
    uniqueIndex("trade_intents_transaction_id_uq")
      .on(table.transactionId)
      .where(sql`${table.transactionId} IS NOT NULL`),
    index("trade_intents_topic_status_idx").on(
      table.tradeTopicId,
      table.status,
      table.createdAt
    ),
    index("trade_intents_requester_idx").on(
      table.requesterPartyType,
      table.requesterPartyId,
      table.status,
      table.createdAt
    ),
    index("trade_intents_poster_idx").on(
      table.posterPartyType,
      table.posterPartyId,
      table.status,
      table.createdAt
    ),
    index("trade_intents_pending_exp_idx").on(table.status, table.expiresAt),
    check(
      "trade_intents_no_same_party_chk",
      sql`${table.buyerPartyType} <> ${table.sellerPartyType} OR ${table.buyerPartyId} <> ${table.sellerPartyId}`
    ),
    check(
      "trade_intents_kind_chk",
      sql`${table.tradeKind} IN ('sell', 'service', 'buy')`
    ),
    check(
      "trade_intents_status_chk",
      sql`${table.status} IN ('Pending', 'Accepted', 'Declined', 'Withdrawn', 'Expired', 'ClosedByTopic')`
    ),
  ]
);

/**
 * 交易意向追加式不可篡改事件历史表（V2-T12）：
 * 由数据库 BEFORE UPDATE OR DELETE 触发器保护，永久不可覆写或删除。
 */
export const tradeIntentEvents = pgTable(
  "trade_intent_events",
  {
    id: serial("id").primaryKey(),
    intentId: integer("intent_id")
      .notNull()
      .references(() => tradeIntents.id, { onDelete: "cascade" }),
    fromStatus: varchar("from_status", { length: 24 }),
    toStatus: varchar("to_status", { length: 24 }).notNull(),
    actorAccountId: integer("actor_account_id"),
    actorPartyType: varchar("actor_party_type", { length: 16 }),
    actorPartyId: integer("actor_party_id"),
    reason: text("reason").notNull().default(""),
    transactionId: integer("transaction_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("trade_intent_events_intent_idx").on(table.intentId, table.createdAt),
  ]
);

/**
 * 轻量正式交易记录主表（V2-T12 建单基线，V2-T13 / V2-T14 继续扩展生命周期能力）。
 */
export const tradeTransactions = pgTable(
  "trade_transactions",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    tradeTopicId: integer("trade_topic_id").notNull(),
    topicPublicId: varchar("topic_public_id", { length: 12 }).notNull(),
    tradeIntentId: integer("trade_intent_id")
      .notNull()
      .unique()
      .references(() => tradeIntents.id, { onDelete: "restrict" }),
    tradeKind: varchar("trade_kind", { length: 16 }).notNull(),
    buyerPartyType: varchar("buyer_party_type", { length: 16 }).notNull(),
    buyerPartyId: integer("buyer_party_id").notNull(),
    sellerPartyType: varchar("seller_party_type", { length: 16 }).notNull(),
    sellerPartyId: integer("seller_party_id").notNull(),
    openedByAccountId: integer("opened_by_account_id").notNull(),
    priceAmountSnapshot: numeric("price_amount_snapshot", { precision: 20, scale: 8 }),
    currencySnapshot: varchar("currency_snapshot", { length: 3 }),
    isNegotiableSnapshot: boolean("is_negotiable_snapshot").notNull().default(false),
    status: varchar("status", { length: 24 }).notNull().default("InProgress"),
    lastMeaningfulActivityAt: timestamp("last_meaningful_activity_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledByPartyType: varchar("cancelled_by_party_type", { length: 16 }),
    cancelledByPartyId: integer("cancelled_by_party_id"),
    cancelledByAccountId: integer("cancelled_by_account_id"),
    cancelReason: text("cancel_reason").notNull().default(""),
    expiredAt: timestamp("expired_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("trade_transactions_topic_status_idx").on(table.tradeTopicId, table.status),
    index("trade_transactions_buyer_idx").on(
      table.buyerPartyType,
      table.buyerPartyId,
      table.status
    ),
    index("trade_transactions_seller_idx").on(
      table.sellerPartyType,
      table.sellerPartyId,
      table.status
    ),
    index("trade_transactions_inactivity_idx").on(
      table.status,
      table.lastMeaningfulActivityAt
    ),
    check(
      "trade_transactions_no_same_party_chk",
      sql`${table.buyerPartyType} <> ${table.sellerPartyType} OR ${table.buyerPartyId} <> ${table.sellerPartyId}`
    ),
    check(
      "trade_transactions_status_chk",
      sql`${table.status} IN ('InProgress', 'CompletionPending', 'Completed', 'Cancelled', 'Expired')`
    ),
  ]
);

export type TradeIntentRow = typeof tradeIntents.$inferSelect;
export type TradeIntentEventRow = typeof tradeIntentEvents.$inferSelect;
export type TradeTransactionRow = typeof tradeTransactions.$inferSelect;

/**
 * 交易记录追加式不可篡改事件历史表（V2-T13）：
 * 由数据库 BEFORE UPDATE OR DELETE 触发器保护，永久不可覆写或物理删除。
 */
export const tradeTransactionEvents = pgTable(
  "trade_transaction_events",
  {
    id: serial("id").primaryKey(),
    transactionId: integer("transaction_id")
      .notNull()
      .references(() => tradeTransactions.id, { onDelete: "restrict" }),
    fromStatus: varchar("from_status", { length: 24 }),
    toStatus: varchar("to_status", { length: 24 }).notNull(),
    eventType: varchar("event_type", { length: 48 }).notNull(),
    actorAccountId: integer("actor_account_id"),
    actorPartyType: varchar("actor_party_type", { length: 16 }),
    actorPartyId: integer("actor_party_id"),
    reason: text("reason").notNull().default(""),
    claimId: integer("claim_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("trade_transaction_events_tx_idx").on(table.transactionId, table.createdAt),
  ]
);

/**
 * 交易完成确认声明历史表（V2-T13）：
 * - 每笔交易同时最多存在一条 Pending 完成声明（部分唯一索引）；
 * - 历史声明记录（Confirmed / Withdrawn / Rejected / TimedOut）永久保留不覆写；
 * - 超时自动退回 InProgress 绝不推定完成且严禁刷新 last_meaningful_activity_at。
 */
export const tradeCompletionClaims = pgTable(
  "trade_completion_claims",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    transactionId: integer("transaction_id")
      .notNull()
      .references(() => tradeTransactions.id, { onDelete: "restrict" }),
    claimantPartyType: varchar("claimant_party_type", { length: 16 }).notNull(),
    claimantPartyId: integer("claimant_party_id").notNull(),
    claimantActorAccountId: integer("claimant_actor_account_id").notNull(),
    note: text("note").notNull().default(""),
    status: varchar("status", { length: 24 }).notNull().default("Pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    responderPartyType: varchar("responder_party_type", { length: 16 }),
    responderPartyId: integer("responder_party_id"),
    responderActorAccountId: integer("responder_actor_account_id"),
    responseReason: text("response_reason").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("trade_completion_claims_pending_tx_uq")
      .on(table.transactionId)
      .where(sql`${table.status} = 'Pending'`),
    index("trade_completion_claims_tx_idx").on(table.transactionId, table.createdAt),
    index("trade_completion_claims_exp_idx").on(table.status, table.expiresAt),
    check(
      "trade_completion_claims_status_chk",
      sql`${table.status} IN ('Pending', 'Confirmed', 'Withdrawn', 'Rejected', 'TimedOut')`
    ),
  ]
);

export type TradeTransactionEventRow = typeof tradeTransactionEvents.$inferSelect;
export type TradeCompletionClaimRow = typeof tradeCompletionClaims.$inferSelect;

/**
 * 单笔交易受控联系方式交换表（V2-T14）：
 * - 仅交易成立后 InProgress 状态下由交易参与主体主动授权披露；
 * - 支持后续撤回；
 * - 交易进入 Completed / Cancelled / Expired 终态后严禁在任何正常详情 API 或 SSR 页面继续展示明文；
 * - 严禁进入公开搜索索引、公开 Topic API、公共缓存或邮件正文。
 */
export const tradeContactDisclosures = pgTable(
  "trade_contact_disclosures",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    transactionId: integer("transaction_id")
      .notNull()
      .references(() => tradeTransactions.id, { onDelete: "restrict" }),
    discloserPartyType: varchar("discloser_party_type", { length: 16 }).notNull(),
    discloserPartyId: integer("discloser_party_id").notNull(),
    discloserActorAccountId: integer("discloser_actor_account_id").notNull(),
    recipientPartyType: varchar("recipient_party_type", { length: 16 }).notNull(),
    recipientPartyId: integer("recipient_party_id").notNull(),
    channelType: varchar("channel_type", { length: 24 }).notNull(),
    contactValue: text("contact_value").notNull(),
    note: text("note").notNull().default(""),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByAccountId: integer("revoked_by_account_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("trade_contact_disclosures_tx_idx").on(table.transactionId, table.createdAt),
    check(
      "trade_contact_disclosures_channel_chk",
      sql`${table.channelType} IN ('email', 'telegram', 'whatsapp', 'phone', 'other')`
    ),
  ]
);

/**
 * 交易参与方追加式进度备注表（V2-T14）：
 * - 属于参与方自述（不代表平台核验），限频防刷并刷新 last_meaningful_activity_at；
 * - 由数据库 BEFORE UPDATE OR DELETE 触发器保护，永久追加不可篡改。
 */
export const tradeProgressUpdates = pgTable(
  "trade_progress_updates",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    transactionId: integer("transaction_id")
      .notNull()
      .references(() => tradeTransactions.id, { onDelete: "restrict" }),
    authorPartyType: varchar("author_party_type", { length: 16 }).notNull(),
    authorPartyId: integer("author_party_id").notNull(),
    authorActorAccountId: integer("author_actor_account_id").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("trade_progress_updates_tx_idx").on(table.transactionId, table.createdAt),
  ]
);

export type TradeContactDisclosureRow = typeof tradeContactDisclosures.$inferSelect;
export type TradeProgressUpdateRow = typeof tradeProgressUpdates.$inferSelect;

/**
 * 双盲双向交易评价表（V2-T16）：
 * - 仅限 Completed 交易在评价窗口内由双方各自提交 1 次（按 Trade Party 维度唯一，提交后普通用户不可修改或物理删除）；
 * - 双盲阶段（blind_pending）对对方及公众完全不可见；双方均提交或过窗定时器触发后公开为 published；
 * - 短期同对 Trade Party 重复交易自动触发 weightFactor 降权以防刷单。
 */
export const tradeReviews = pgTable(
  "trade_reviews",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    transactionId: integer("transaction_id")
      .notNull()
      .references(() => tradeTransactions.id, { onDelete: "restrict" }),
    reviewerPartyType: varchar("reviewer_party_type", { length: 16 }).notNull(),
    reviewerPartyId: integer("reviewer_party_id").notNull(),
    reviewerActorAccountId: integer("reviewer_actor_account_id").notNull(),
    revieweePartyType: varchar("reviewee_party_type", { length: 16 }).notNull(),
    revieweePartyId: integer("reviewee_party_id").notNull(),
    sentiment: varchar("sentiment", { length: 16 }).notNull(),
    comment: text("comment").notNull(),
    visibilityStatus: varchar("visibility_status", { length: 24 })
      .notNull()
      .default("blind_pending"),
    blindRevealDeadline: timestamp("blind_reveal_deadline", { withTimezone: true }).notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    weightFactor: numeric("weight_factor", { precision: 4, scale: 2 })
      .notNull()
      .default("1.00"),
    replyBody: text("reply_body"),
    replyActorAccountId: integer("reply_actor_account_id"),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    moderatedReason: text("moderated_reason").notNull().default(""),
    moderatedAt: timestamp("moderated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("trade_reviews_tx_reviewer_uq").on(
      table.transactionId,
      table.reviewerPartyType,
      table.reviewerPartyId
    ),
    index("trade_reviews_blind_deadline_idx").on(table.visibilityStatus, table.blindRevealDeadline),
    index("trade_reviews_reviewee_vis_idx").on(
      table.revieweePartyType,
      table.revieweePartyId,
      table.visibilityStatus,
      table.publishedAt
    ),
    check(
      "trade_reviews_sentiment_chk",
      sql`${table.sentiment} IN ('positive', 'neutral', 'negative')`
    ),
    check(
      "trade_reviews_visibility_chk",
      sql`${table.visibilityStatus} IN ('blind_pending', 'published', 'moderation_hidden', 'purged')`
    ),
  ]
);

/**
 * 商家独立信誉聚合统计表（V2-T16）：
 * - 仅由已完成且已公开（published）的非隐藏评价加权聚合而来；
 * - 与个人 Trust Level、Credit 与 Merchant Verification 三者彻底独立正交。
 */
export const merchantReputationStats = pgTable("merchant_reputation_stats", {
  merchantId: integer("merchant_id").primaryKey(),
  totalPublishedCount: integer("total_published_count").notNull().default(0),
  positiveCount: integer("positive_count").notNull().default(0),
  neutralCount: integer("neutral_count").notNull().default(0),
  negativeCount: integer("negative_count").notNull().default(0),
  weightedPositiveScore: numeric("weighted_positive_score", { precision: 12, scale: 2 })
    .notNull()
    .default("0.00"),
  weightedTotalScore: numeric("weighted_total_score", { precision: 12, scale: 2 })
    .notNull()
    .default("0.00"),
  positiveRatePercent: numeric("positive_rate_percent", { precision: 5, scale: 2 })
    .notNull()
    .default("0.00"),
  reputationBadgeLevel: varchar("reputation_badge_level", { length: 24 })
    .notNull()
    .default("insufficient"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type TradeReviewRow = typeof tradeReviews.$inferSelect;
export type MerchantReputationStatsRow = typeof merchantReputationStats.$inferSelect;
