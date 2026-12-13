import {
  index,
  integer,
  pgTable,
  serial,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const upvotes = pgTable(
  "upvotes",
  {
    id: serial("id").primaryKey(),
    voterAccountId: integer("voter_account_id").notNull(),
    targetType: varchar("target_type", { length: 16 }).notNull(),
    targetId: integer("target_id").notNull(),
    targetAuthorAccountId: integer("target_author_account_id").notNull(),
    creditAwarded: integer("credit_awarded").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("upvotes_voter_target_uq").on(
      table.voterAccountId,
      table.targetType,
      table.targetId
    ),
    index("upvotes_voter_author_created_idx").on(
      table.voterAccountId,
      table.targetAuthorAccountId,
      table.createdAt
    ),
  ]
);

export const dailyCheckins = pgTable(
  "daily_checkins",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id").notNull(),
    checkinDate: varchar("checkin_date", { length: 10 }).notNull(),
    creditAwarded: integer("credit_awarded").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("daily_checkins_account_date_uq").on(
      table.accountId,
      table.checkinDate
    ),
  ]
);

export const creditLedger = pgTable(
  "credit_ledger",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id").notNull(),
    delta: integer("delta").notNull(),
    reason: varchar("reason", { length: 32 }).notNull(),
    sourceType: varchar("source_type", { length: 32 }).notNull(),
    sourceId: varchar("source_id", { length: 64 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 128 }).notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("credit_ledger_account_created_idx").on(table.accountId, table.createdAt),
  ]
);

export const bookmarks = pgTable(
  "bookmarks",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id").notNull(),
    topicId: integer("topic_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("bookmarks_account_topic_uq").on(table.accountId, table.topicId),
    index("bookmarks_account_created_idx").on(table.accountId, table.createdAt),
  ]
);

export const watches = pgTable(
  "watches",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id").notNull(),
    topicId: integer("topic_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("watches_account_topic_uq").on(table.accountId, table.topicId),
    index("watches_topic_account_idx").on(table.topicId, table.accountId),
  ]
);

export const topicIgnores = pgTable(
  "topic_ignores",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id").notNull(),
    topicId: integer("topic_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("topic_ignores_account_topic_uq").on(table.accountId, table.topicId),
    index("topic_ignores_account_idx").on(table.accountId, table.topicId),
  ]
);

export type UpvoteRow = typeof upvotes.$inferSelect;
export type DailyCheckinRow = typeof dailyCheckins.$inferSelect;
export type CreditLedgerRow = typeof creditLedger.$inferSelect;
export type BookmarkRow = typeof bookmarks.$inferSelect;
export type WatchRow = typeof watches.$inferSelect;
export type TopicIgnoreRow = typeof topicIgnores.$inferSelect;
