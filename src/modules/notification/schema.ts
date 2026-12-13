import { sql } from "drizzle-orm";
import {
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
