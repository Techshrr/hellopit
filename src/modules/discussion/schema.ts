import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const topics = pgTable(
  "topics",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    nodeId: integer("node_id").notNull(),
    authorAccountId: integer("author_account_id").notNull(),
    authorPartyType: varchar("author_party_type", { length: 16 })
      .notNull()
      .default("member"),
    merchantId: integer("merchant_id"),
    title: varchar("title", { length: 160 }).notNull(),
    bodyMarkdown: text("body_markdown").notNull(),
    bodyHtml: text("body_html").notNull(),
    topicType: varchar("topic_type", { length: 16 }).notNull().default("discussion"),
    status: varchar("status", { length: 24 }).notNull().default("active"),
    isLocked: boolean("is_locked").notNull().default(false),
    isPinned: boolean("is_pinned").notNull().default(false),
    pinScope: text("pin_scope").notNull().default("node"),
    pinPriority: integer("pin_priority").notNull().default(0),
    pinExpiresAt: timestamp("pin_expires_at", { withTimezone: true }),
    isSunk: boolean("is_sunk").notNull().default(false),
    maxFloor: integer("max_floor").notNull().default(0),
    replyCount: integer("reply_count").notNull().default(0),
    upvoteCount: integer("upvote_count").notNull().default(0),
    hotScore: doublePrecision("hot_score").notNull().default(0),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }).notNull().defaultNow(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("topics_status_active_idx").on(table.status, table.lastActiveAt, table.id),
    index("topics_status_created_idx").on(table.status, table.createdAt, table.id),
    index("topics_status_hot_idx").on(table.status, table.hotScore, table.id),
    index("topics_node_status_active_idx").on(
      table.nodeId,
      table.status,
      table.lastActiveAt,
      table.id
    ),
    index("topics_author_created_idx").on(table.authorAccountId, table.createdAt),
  ]
);

export const replies = pgTable(
  "replies",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    topicId: integer("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    floor: integer("floor").notNull(),
    authorAccountId: integer("author_account_id").notNull(),
    bodyMarkdown: text("body_markdown").notNull(),
    bodyHtml: text("body_html").notNull(),
    status: varchar("status", { length: 24 }).notNull().default("active"),
    upvoteCount: integer("upvote_count").notNull().default(0),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("replies_topic_floor_uq").on(table.topicId, table.floor),
    index("replies_author_created_idx").on(table.authorAccountId, table.createdAt),
  ]
);

export const appends = pgTable(
  "appends",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    targetType: varchar("target_type", { length: 16 }).notNull(),
    targetId: integer("target_id").notNull(),
    authorAccountId: integer("author_account_id").notNull(),
    seq: integer("seq").notNull(),
    bodyMarkdown: text("body_markdown").notNull(),
    bodyHtml: text("body_html").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("appends_target_seq_uq").on(
      table.targetType,
      table.targetId,
      table.seq
    ),
    index("appends_target_idx").on(table.targetType, table.targetId, table.seq),
  ]
);

export const tradeDetails = pgTable(
  "trade_details",
  {
    id: serial("id").primaryKey(),
    topicId: integer("topic_id")
      .notNull()
      .unique()
      .references(() => topics.id, { onDelete: "cascade" }),
    tradeKind: varchar("trade_kind", { length: 16 }).notNull(),
    tradeStatus: varchar("trade_status", { length: 24 }).notNull().default("Active"),
    priceAmount: varchar("price_amount", { length: 32 }),
    currency: varchar("currency", { length: 8 }),
    isNegotiable: boolean("is_negotiable").notNull().default(false),
    contactInfo: text("contact_info"),
    contactVisibility: varchar("contact_visibility", { length: 16 })
      .notNull()
      .default("member"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("trade_details_kind_status_idx").on(table.tradeKind, table.tradeStatus),
  ]
);

export const tradeStatusHistory = pgTable(
  "trade_status_history",
  {
    id: serial("id").primaryKey(),
    topicId: integer("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    actorAccountId: integer("actor_account_id"),
    actorRole: varchar("actor_role", { length: 16 }).notNull(),
    fromStatus: varchar("from_status", { length: 24 }),
    toStatus: varchar("to_status", { length: 24 }).notNull(),
    reason: text("reason").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("trade_status_history_topic_created_idx").on(table.topicId, table.createdAt),
  ]
);

export type TopicRow = typeof topics.$inferSelect;
export type ReplyRow = typeof replies.$inferSelect;
export type AppendRow = typeof appends.$inferSelect;
export type TradeDetailRow = typeof tradeDetails.$inferSelect;
export type TradeStatusHistoryRow = typeof tradeStatusHistory.$inferSelect;
