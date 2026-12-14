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

export const LEGAL_MODULE_NAME = "legal" as const;

/**
 * 法律政策主文档目录（V2-T04）：固定覆盖 8 项核心规范文档。
 */
export const legalDocuments = pgTable("legal_documents", {
  id: serial("id").primaryKey(),
  slug: varchar("slug", { length: 64 }).notNull().unique(),
  docType: varchar("doc_type", { length: 48 }).notNull().unique(),
  defaultTitleZhCn: varchar("default_title_zh_cn", { length: 160 }).notNull(),
  requiredAtScope: varchar("required_at_scope", { length: 32 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 不可变法律文档版本表（按 `(document_id, version, locale)` 唯一）：
 * 数据库触发器禁止已发布版本内容原位篡改或物理删除；内容以 SHA-256 存证。
 */
export const legalDocumentVersions = pgTable(
  "legal_document_versions",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    documentId: integer("document_id")
      .notNull()
      .references(() => legalDocuments.id, { onDelete: "restrict" }),
    version: varchar("version", { length: 32 }).notNull(),
    locale: varchar("locale", { length: 16 }).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    summary: text("summary").notNull().default(""),
    bodyMarkdown: text("body_markdown").notNull(),
    contentSha256: varchar("content_sha256", { length: 64 }).notNull(),
    isMajorRevision: boolean("is_major_revision").notNull().default(false),
    effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
    publishedByAccountId: integer("published_by_account_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("legal_doc_versions_doc_ver_loc_uq").on(
      table.documentId,
      table.version,
      table.locale
    ),
    index("legal_doc_versions_doc_effective_idx").on(
      table.documentId,
      table.locale,
      table.effectiveAt
    ),
  ]
);

/**
 * 法律条款与隐私告知确认存证记录（严禁与营销授权混存）。
 */
export const legalAcceptances = pgTable(
  "legal_acceptances",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    accountId: integer("account_id").notNull(),
    merchantId: integer("merchant_id"),
    documentId: integer("document_id")
      .notNull()
      .references(() => legalDocuments.id, { onDelete: "restrict" }),
    documentVersionId: integer("document_version_id")
      .notNull()
      .references(() => legalDocumentVersions.id, { onDelete: "restrict" }),
    docType: varchar("doc_type", { length: 48 }).notNull(),
    version: varchar("version", { length: 32 }).notNull(),
    locale: varchar("locale", { length: 16 }).notNull(),
    acceptanceType: varchar("acceptance_type", { length: 32 }).notNull(),
    actionContext: varchar("action_context", { length: 32 }).notNull(),
    ipHash: varchar("ip_hash", { length: 64 }),
    userAgentHash: varchar("user_agent_hash", { length: 64 }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("legal_acceptances_acct_ver_uq")
      .on(table.accountId, table.documentVersionId)
      .where(sql`${table.merchantId} IS NULL`),
    uniqueIndex("legal_acceptances_acct_merch_ver_uq")
      .on(table.accountId, table.merchantId, table.documentVersionId)
      .where(sql`${table.merchantId} IS NOT NULL`),
    index("legal_acceptances_acct_doc_idx").on(table.accountId, table.docType, table.acceptedAt),
  ]
);

/**
 * 可选授权与 Cookie 偏好记录（独立存储，不与强制条款捆绑）。
 */
export const consentRecords = pgTable(
  "consent_records",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    accountId: integer("account_id"),
    anonymousSubjectHash: varchar("anonymous_subject_hash", { length: 64 }),
    consentCategory: varchar("consent_category", { length: 32 }).notNull(),
    granted: boolean("granted").notNull(),
    locale: varchar("locale", { length: 16 }).notNull().default("zh-CN"),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("consent_records_acct_cat_idx").on(table.accountId, table.consentCategory, table.recordedAt),
  ]
);

/**
 * ISO 3166-1 alpha-2 地区合规与商家准入开关策略表（V2-T05）：
 * 未配置地区默认拒绝商家入驻（individualMerchantEnabled / businessMerchantEnabled = false），
 * 并支持按国家/地区差异化配置年龄门槛、隐私请求处理期限与贸易开放状态。
 */
export const jurisdictionPolicies = pgTable("jurisdiction_policies", {
  countryCode: varchar("country_code", { length: 2 }).primaryKey(),
  individualMerchantEnabled: boolean("individual_merchant_enabled").notNull().default(false),
  businessMerchantEnabled: boolean("business_merchant_enabled").notNull().default(false),
  tradeEnabled: boolean("trade_enabled").notNull().default(false),
  minimumAge: integer("minimum_age"),
  privacyRequestSlaDays: integer("privacy_request_sla_days"),
  notes: text("notes").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
