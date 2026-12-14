import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    recipientAccountId: integer("recipient_account_id").notNull(),
    type: varchar("type", { length: 32 }).notNull(),
    actorAccountId: integer("actor_account_id"),
    topicPublicId: varchar("topic_public_id", { length: 12 }),
    replyPublicId: varchar("reply_public_id", { length: 12 }),
    floor: integer("floor"),
    aggregateKey: varchar("aggregate_key", { length: 128 }),
    aggregateCount: integer("aggregate_count").notNull().default(1),
    title: varchar("title", { length: 200 }).notNull().default(""),
    excerpt: text("excerpt").notNull().default(""),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("notifications_recipient_aggregate_uq")
      .on(table.recipientAccountId, table.aggregateKey)
      .where(sql`${table.aggregateKey} IS NOT NULL`),
    index("notifications_recipient_id_idx").on(table.recipientAccountId, table.id),
    index("notifications_recipient_read_idx").on(table.recipientAccountId, table.readAt),
  ]
);

export type NotificationRow = typeof notifications.$inferSelect;

/**
 * 集中邮件投递审计记录表（V2-T07）：
 * 仅记录模板元数据、脱敏收件人引用与投递终态；严禁存储明文 Token、私密联系方式或认证材料原文。
 */
export const emailDeliveries = pgTable(
  "email_deliveries",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    outboxEventId: integer("outbox_event_id"),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull().unique(),
    eventType: varchar("event_type", { length: 96 }).notNull(),
    templateId: varchar("template_id", { length: 96 }).notNull(),
    category: varchar("category", { length: 32 }).notNull(),
    deliveryPath: varchar("delivery_path", { length: 16 }).notNull(),
    recipientAccountId: integer("recipient_account_id"),
    recipientEmailHash: varchar("recipient_email_hash", { length: 64 }).notNull(),
    recipientEmailMasked: varchar("recipient_email_masked", { length: 128 }).notNull(),
    effectiveLocale: varchar("effective_locale", { length: 16 }).notNull(),
    fallbackUsed: boolean("fallback_used").notNull().default(false),
    status: varchar("status", { length: 32 }).notNull(),
    providerMessageId: varchar("provider_message_id", { length: 160 }),
    errorCode: varchar("error_code", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (table) => [
    index("email_deliveries_event_idx").on(table.eventType, table.createdAt),
    index("email_deliveries_status_idx").on(table.status, table.createdAt),
    index("email_deliveries_recipient_hash_idx").on(table.recipientEmailHash, table.createdAt),
  ]
);

export type EmailDeliveryRow = typeof emailDeliveries.$inferSelect;

/**
 * 邮件通知可选类别偏好表（V2-T08）：
 * 仅控制可选类别（community_activity / trade_updates / product_updates）；
 * 必要安全与关键交易通知（mandatory）不可关闭。
 */
export const emailPreferences = pgTable("email_preferences", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").notNull().unique(),
  communityActivityEnabled: boolean("community_activity_enabled").notNull().default(true),
  tradeUpdatesEnabled: boolean("trade_updates_enabled").notNull().default(true),
  productUpdatesEnabled: boolean("product_updates_enabled").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 邮件退订令牌表（仅保存 SHA-256 哈希，不暴露明文 Token 或邮箱）。
 */
export const emailUnsubscribeTokens = pgTable(
  "email_unsubscribe_tokens",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    accountId: integer("account_id").notNull(),
    category: varchar("category", { length: 32 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("email_unsub_tokens_acct_idx").on(table.accountId, table.category),
  ]
);

/**
 * 退订操作审计记录（只增不改，记录来源 web_confirm / one_click_rfc8058 / preference_center）。
 */
export const emailUnsubscribeLogs = pgTable(
  "email_unsubscribe_logs",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    accountId: integer("account_id").notNull(),
    recipientEmailHash: varchar("recipient_email_hash", { length: 64 }).notNull(),
    category: varchar("category", { length: 32 }).notNull(),
    source: varchar("source", { length: 32 }).notNull(),
    outcome: varchar("outcome", { length: 48 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("email_unsub_logs_acct_idx").on(table.accountId, table.createdAt),
  ]
);

/**
 * 硬退信（SMTP 5xx）与垃圾邮件投诉抑制表。
 */
export const emailSuppressions = pgTable(
  "email_suppressions",
  {
    id: serial("id").primaryKey(),
    emailHash: varchar("email_hash", { length: 64 }).notNull().unique(),
    emailMasked: varchar("email_masked", { length: 128 }).notNull(),
    reason: varchar("reason", { length: 32 }).notNull(),
    providerDetail: text("provider_detail").notNull().default(""),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("email_suppressions_active_idx").on(table.active, table.reason),
  ]
);
