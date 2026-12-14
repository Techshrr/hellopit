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
