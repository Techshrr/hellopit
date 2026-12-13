import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

export const topics = pgTable(
  "topics",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    nodeId: integer("node_id").notNull(),
    authorAccountId: integer("author_account_id").notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    bodyMarkdown: text("body_markdown").notNull(),
    bodyHtml: text("body_html").notNull(),
    topicType: varchar("topic_type", { length: 16 }).notNull().default("discussion"),
    status: varchar("status", { length: 24 }).notNull().default("active"),
    isLocked: boolean("is_locked").notNull().default(false),
    isSunk: boolean("is_sunk").notNull().default(false),
    maxFloor: integer("max_floor").notNull().default(0),
    replyCount: integer("reply_count").notNull().default(0),
    upvoteCount: integer("upvote_count").notNull().default(0),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }).notNull().defaultNow(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("topics_status_active_idx").on(table.status, table.lastActiveAt, table.id),
    index("topics_status_created_idx").on(table.status, table.createdAt, table.id),
    index("topics_node_status_active_idx").on(
      table.nodeId,
      table.status,
      table.lastActiveAt,
      table.id
    ),
    index("topics_author_created_idx").on(table.authorAccountId, table.createdAt),
  ]
);

export type TopicRow = typeof topics.$inferSelect;
