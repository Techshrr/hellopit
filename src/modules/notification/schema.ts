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
