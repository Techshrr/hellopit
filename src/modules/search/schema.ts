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

/**
 * 站内检索公开文档投影表：
 * 结构上仅保存已清洗的公开纯文本与公开元数据，绝不存储联系方式或私密字段；
 * 已撤回、隐藏或物理清除的内容由服务层同步删除。
 */
export const searchDocuments = pgTable(
  "search_documents",
  {
    id: serial("id").primaryKey(),
    docType: varchar("doc_type", { length: 16 }).notNull(),
    docPublicId: varchar("doc_public_id", { length: 12 }).notNull(),
    topicPublicId: varchar("topic_public_id", { length: 12 }).notNull(),
    floor: integer("floor"),
    nodeSlug: varchar("node_slug", { length: 64 }).notNull(),
    authorUsernameLower: varchar("author_username_lower", { length: 20 }),
    authorDisplayName: varchar("author_display_name", { length: 64 }).notNull().default(""),
    topicType: varchar("topic_type", { length: 16 }).notNull().default("discussion"),
    tradeKind: varchar("trade_kind", { length: 16 }),
    tradeStatus: varchar("trade_status", { length: 24 }),
    title: text("title").notNull().default(""),
    bodyPlain: text("body_plain").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("search_documents_doc_type_public_id_uq").on(
      table.docType,
      table.docPublicId
    ),
    index("search_documents_topic_public_id_idx").on(table.topicPublicId),
    index("search_documents_node_slug_idx").on(table.nodeSlug),
    index("search_documents_author_lower_idx").on(table.authorUsernameLower),
    index("search_documents_topic_type_trade_idx").on(
      table.topicType,
      table.tradeKind,
      table.tradeStatus
    ),
  ]
);

export type SearchDocumentRow = typeof searchDocuments.$inferSelect;
