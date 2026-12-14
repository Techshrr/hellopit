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

export const MERCHANT_MODULE_NAME = "merchant" as const;

/**
 * 商家核心主体表（V2-T09）：
 * 明确隔离商家认证/经营态与 Member 社区 Trust Level。
 */
export const merchants = pgTable(
  "merchants",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    merchantType: varchar("merchant_type", { length: 16 }).notNull(),
    operatingStatus: varchar("operating_status", { length: 24 }).notNull(),
    displayName: varchar("display_name", { length: 100 }).notNull(),
    slug: varchar("slug", { length: 64 }).notNull().unique(),
    bio: text("bio").notNull().default(""),
    logoAssetId: integer("logo_asset_id"),
    verificationCountryCode: varchar("verification_country_code", { length: 2 }),
    registrationCountryCode: varchar("registration_country_code", { length: 2 }),
    operatingCountryCode: varchar("operating_country_code", { length: 2 }),
    legalName: varchar("legal_name", { length: 160 }).notNull().default(""),
    publicWebsiteUrl: varchar("public_website_url", { length: 255 }),
    publicSupportUrl: varchar("public_support_url", { length: 255 }),
    publicContactInfo: text("public_contact_info").notNull().default(""),
    showPublicContactInfo: boolean("show_public_contact_info").notNull().default(false),
    badgeScope: varchar("badge_scope", { length: 32 }).notNull().default("none"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    expiringReminderForExpiresAt: timestamp("expiring_reminder_for_expires_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("merchants_type_status_idx").on(table.merchantType, table.operatingStatus),
  ]
);

/**
 * 个人商家自然人 1:1 防重与冻结阻断表（V2-T09）：
 * - 严禁存储未加盐裸哈希或明文证件号；
 * - 优先使用服务商稳定主体令牌或带版本控制的 Keyed HMAC-SHA256；
 * - `suspended_blocked` 永久阻止同一自然人注销换号重新申领个人商家。
 */
export const individualMerchantIdentities = pgTable(
  "individual_merchant_identities",
  {
    merchantId: integer("merchant_id")
      .primaryKey()
      .references(() => merchants.id, { onDelete: "cascade" }),
    ownerAccountId: integer("owner_account_id").notNull(),
    naturalPersonFingerprintHash: varchar("natural_person_fingerprint_hash", { length: 64 })
      .notNull()
      .unique(),
    hmacKeyVersion: integer("hmac_key_version").notNull(),
    identityCountryCode: varchar("identity_country_code", { length: 2 }).notNull(),
    identityDocType: varchar("identity_doc_type", { length: 32 }).notNull(),
    providerName: varchar("provider_name", { length: 64 }).notNull().default("manual_hmac"),
    providerSubjectToken: varchar("provider_subject_token", { length: 160 }),
    providerReferenceId: varchar("provider_reference_id", { length: 160 }),
    identityStatus: varchar("identity_status", { length: 24 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("individual_identities_provider_subject_uq")
      .on(table.providerName, table.providerSubjectToken)
      .where(sql`${table.providerSubjectToken} IS NOT NULL`),
    index("individual_identities_owner_acct_idx").on(table.ownerAccountId),
  ]
);

/**
 * 商家成员授权表（V2-T09）：
 * - Individual Merchant 严格 1:1 仅有唯一 owner 且禁止邀请他人；
 * - Business Merchant 划分为 owner / trade_manager / editor，其中 Editor 零交易权；
 * - 撤权（revoked）立即拦截后续权限校验，并保留历史操作审计。
 */
export const merchantMemberships = pgTable(
  "merchant_memberships",
  {
    id: serial("id").primaryKey(),
    merchantId: integer("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
    accountId: integer("account_id").notNull(),
    role: varchar("role", { length: 24 }).notNull(),
    status: varchar("status", { length: 16 }).notNull().default("active"),
    invitedByAccountId: integer("invited_by_account_id"),
    acceptedLegalVersionId: integer("accepted_legal_version_id"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("merchant_memberships_merchant_acct_uq").on(table.merchantId, table.accountId),
    index("merchant_memberships_acct_status_idx").on(table.accountId, table.status, table.role),
  ]
);

/**
 * 企业商家团队成员邀请表（仅存 Token 哈希；路径 A 发信，明文 Token 不落库/不进 Outbox）。
 */
export const merchantMemberInvitations = pgTable(
  "merchant_member_invitations",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    merchantId: integer("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
    invitedEmailLower: varchar("invited_email_lower", { length: 255 }).notNull(),
    role: varchar("role", { length: 24 }).notNull(),
    invitedByAccountId: integer("invited_by_account_id").notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedByAccountId: integer("accepted_by_account_id"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("merchant_invites_merchant_email_idx").on(table.merchantId, table.invitedEmailLower),
  ]
);

/**
 * 两阶段原子 Owner 所有权转移单（V2-T09）：
 * 新 Owner 接受时同一事务升级新 Owner 并强制降级或移除旧 Owner。
 */
export const merchantOwnershipTransfers = pgTable(
  "merchant_ownership_transfers",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    merchantId: integer("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
    fromOwnerAccountId: integer("from_owner_account_id").notNull(),
    toMemberAccountId: integer("to_member_account_id").notNull(),
    downgradePreviousOwnerTo: varchar("downgrade_previous_owner_to", { length: 24 })
      .notNull()
      .default("trade_manager"),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    status: varchar("status", { length: 24 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("merchant_transfers_merchant_status_idx").on(table.merchantId, table.status),
  ]
);

/**
 * 追加式不可篡改商家状态与所有权历史审计表（V2-T09）：
 * 迁移 SQL 附带 BEFORE UPDATE OR DELETE 触发器严禁覆写或物理删除。
 */
export const merchantStatusHistory = pgTable(
  "merchant_status_history",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    merchantId: integer("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
    fromStatus: varchar("from_status", { length: 24 }),
    toStatus: varchar("to_status", { length: 24 }).notNull(),
    actorAccountId: integer("actor_account_id"),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("merchant_status_history_merchant_created_idx").on(
      table.merchantId,
      table.createdAt
    ),
  ]
);

/**
 * 商家主体认证申请工作流表（V2-T10）：
 * 申请状态 Draft -> Submitted -> UnderReview <-> NeedsInformation -> Verified | Rejected，
 * 明确与 merchants.operating_status（verified / expired / withdrawn / suspended）分开建模。
 */
export const merchantApplications = pgTable(
  "merchant_applications",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    merchantId: integer("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
    applicantAccountId: integer("applicant_account_id").notNull(),
    merchantType: varchar("merchant_type", { length: 16 }).notNull(),
    status: varchar("status", { length: 24 }).notNull(),
    submittedJurisdiction: varchar("submitted_jurisdiction", { length: 2 }),
    summaryNote: text("summary_note").notNull().default(""),
    reviewerNotes: text("reviewer_notes").notNull().default(""),
    rejectionReason: text("rejection_reason").notNull().default(""),
    allowReapply: boolean("allow_reapply").notNull().default(true),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("merchant_applications_merchant_status_idx").on(table.merchantId, table.status),
  ]
);

/**
 * 审核核验结论记录表（V2-T10）。
 */
export const merchantVerificationCases = pgTable(
  "merchant_verification_cases",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    merchantId: integer("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
    applicationId: integer("application_id")
      .notNull()
      .references(() => merchantApplications.id, { onDelete: "cascade" }),
    reviewerAccountId: integer("reviewer_account_id").notNull(),
    decision: varchar("decision", { length: 24 }).notNull(),
    notes: text("notes").notNull().default(""),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("merchant_verification_cases_app_idx").on(table.applicationId, table.createdAt),
  ]
);

/**
 * 商家认证私有敏件元数据表（V2-T10）：
 * 与 V1 公开媒体桶完全隔离，仅存独立私有加密对象的键值与 AES-256-GCM 认证标签，严禁公开 CDN URL，
 * 并由 Worker 按 retention_until 物理清理过期敏件原件。
 */
export const merchantEvidences = pgTable(
  "merchant_evidences",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    merchantId: integer("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
    applicationId: integer("application_id")
      .notNull()
      .references(() => merchantApplications.id, { onDelete: "cascade" }),
    uploadedByAccountId: integer("uploaded_by_account_id").notNull(),
    evidenceType: varchar("evidence_type", { length: 32 }).notNull(),
    bucketScope: varchar("bucket_scope", { length: 32 }).notNull().default("private_evidence"),
    objectKey: varchar("object_key", { length: 255 }).notNull().unique(),
    mimeType: varchar("mime_type", { length: 64 }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    ciphertextSha256: varchar("ciphertext_sha256", { length: 64 }).notNull(),
    ivHex: varchar("iv_hex", { length: 32 }).notNull(),
    authTagHex: varchar("auth_tag_hex", { length: 32 }).notNull(),
    retentionUntil: timestamp("retention_until", { withTimezone: true }).notNull(),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("merchant_evidences_app_idx").on(table.applicationId),
    index("merchant_evidences_retention_idx").on(table.purgedAt, table.retentionUntil),
  ]
);

/**
 * 敏件后台短时查阅审计日志表（V2-T10）：每次 Admin 解密查阅均强制落库审计。
 */
export const merchantEvidenceAccessLogs = pgTable(
  "merchant_evidence_access_logs",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    evidenceId: integer("evidence_id")
      .notNull()
      .references(() => merchantEvidences.id, { onDelete: "cascade" }),
    actorAccountId: integer("actor_account_id").notNull(),
    accessReason: text("access_reason").notNull(),
    accessedAt: timestamp("accessed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("merchant_evidence_access_ev_idx").on(table.evidenceId, table.accessedAt),
  ]
);
