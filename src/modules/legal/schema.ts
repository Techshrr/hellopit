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

/**
 * 隐私权利请求记录表（V2-T06）：
 * 支持访问、导出、更正、删除与合规投诉；兼容已登录（含恢复态）及无法登录/失白名单用户受控入口。
 */
export const privacyRequests = pgTable(
  "privacy_requests",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    requesterAccountId: integer("requester_account_id"),
    requesterEmailHash: varchar("requester_email_hash", { length: 64 }).notNull(),
    requesterEmailMasked: varchar("requester_email_masked", { length: 128 }).notNull(),
    requesterEmailAllowlisted: boolean("requester_email_allowlisted").notNull().default(false),
    requestType: varchar("request_type", { length: 24 }).notNull(),
    status: varchar("status", { length: 32 }).notNull(),
    deliveryChannel: varchar("delivery_channel", { length: 36 }).notNull(),
    verificationTokenHash: varchar("verification_token_hash", { length: 64 }),
    verificationExpiresAt: timestamp("verification_expires_at", { withTimezone: true }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    countryCode: varchar("country_code", { length: 2 }),
    locale: varchar("locale", { length: 16 }).notNull().default("zh-CN"),
    slaDueAt: timestamp("sla_due_at", { withTimezone: true }),
    details: text("details").notNull().default(""),
    resolutionSummary: text("resolution_summary").notNull().default(""),
    internalNotes: text("internal_notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    index("privacy_requests_acct_idx").on(table.requesterAccountId, table.createdAt),
    index("privacy_requests_status_sla_idx").on(table.status, table.slaDueAt),
    index("privacy_requests_email_hash_idx").on(table.requesterEmailHash, table.createdAt),
  ]
);

/**
 * 异步个人数据脱敏导出任务表（V2-T06）：
 * 由 Worker 异步聚合个人允许导出的数据并严格过滤第三方联系方式与审核内部备注。
 */
export const privacyExportJobs = pgTable(
  "privacy_export_jobs",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    privacyRequestId: integer("privacy_request_id")
      .notNull()
      .unique()
      .references(() => privacyRequests.id, { onDelete: "cascade" }),
    accountId: integer("account_id").notNull(),
    status: varchar("status", { length: 24 }).notNull(),
    bundleJson: text("bundle_json"),
    bundleSha256: varchar("bundle_sha256", { length: 64 }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    downloadedAt: timestamp("downloaded_at", { withTimezone: true }),
    errorMessage: text("error_message").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("privacy_export_jobs_acct_status_idx").on(table.accountId, table.status),
  ]
);

/**
 * 数据留存与法定期限策略表（V2-T06）：天数保留为空/可配置，由法务与部署配置决定。
 */
export const retentionRules = pgTable("retention_rules", {
  ruleKey: varchar("rule_key", { length: 64 }).primaryKey(),
  category: varchar("category", { length: 48 }).notNull(),
  retentionDays: integer("retention_days"),
  legalBasis: varchar("legal_basis", { length: 64 }).notNull(),
  deletionStrategy: varchar("deletion_strategy", { length: 48 }).notNull(),
  description: text("description").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
