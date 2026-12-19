import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const accounts = pgTable(
  "accounts",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    username: varchar("username", { length: 20 }).notNull(),
    usernameLower: varchar("username_lower", { length: 20 }).notNull().unique(),
    email: varchar("email", { length: 254 }),
    emailLower: varchar("email_lower", { length: 254 }),
    pendingEmail: varchar("pending_email", { length: 254 }),
    passwordHash: text("password_hash"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    role: varchar("role", { length: 16 }).notNull().default("member"),
    isBootstrapAdmin: boolean("is_bootstrap_admin").notNull().default(false),
    bio: varchar("bio", { length: 280 }),
    avatarUrl: varchar("avatar_url", { length: 512 }),
    locale: varchar("locale", { length: 16 }).notNull().default("zh-CN"),
    timeZone: varchar("time_zone", { length: 64 }).notNull().default("UTC"),
    residenceCountryCode: varchar("residence_country_code", { length: 2 }),
    trustLevel: integer("trust_level").notNull().default(0),
    manualTrustLevelOverride: integer("manual_trust_level_override"),
    manualTrustLevelReason: text("manual_trust_level_reason"),
    manualTrustLevelUpdatedAt: timestamp("manual_trust_level_updated_at", {
      withTimezone: true,
    }),
    status: varchar("status", { length: 24 }).notNull().default("active"),
    mutedUntil: timestamp("muted_until", { withTimezone: true }),
    bannedUntil: timestamp("banned_until", { withTimezone: true }),
    usernameChangedAt: timestamp("username_changed_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("accounts_email_lower_active_uq")
      .on(table.emailLower)
      .where(sql`${table.deletedAt} IS NULL AND ${table.emailLower} IS NOT NULL`),
    index("accounts_status_idx").on(table.status),
  ]
);

export const sessions = pgTable(
  "sessions",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    userAgent: varchar("user_agent", { length: 512 }),
    ipAddress: varchar("ip_address", { length: 64 }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("sessions_account_id_idx").on(table.accountId),
    index("sessions_expires_at_idx").on(table.expiresAt),
  ]
);

export const authTokens = pgTable(
  "auth_tokens",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    purpose: varchar("purpose", { length: 32 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    targetEmail: varchar("target_email", { length: 254 }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("auth_tokens_account_purpose_idx").on(table.accountId, table.purpose),
    index("auth_tokens_expires_at_idx").on(table.expiresAt),
  ]
);

export const oauthIdentities = pgTable(
  "oauth_identities",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 32 }).notNull(),
    providerUserId: varchar("provider_user_id", { length: 128 }).notNull(),
    providerLogin: varchar("provider_login", { length: 128 }),
    providerEmail: varchar("provider_email", { length: 254 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("oauth_identities_provider_uid_uq").on(
      table.provider,
      table.providerUserId
    ),
    uniqueIndex("oauth_identities_account_provider_uq").on(
      table.accountId,
      table.provider
    ),
  ]
);

export const usernameAliases = pgTable(
  "username_aliases",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    aliasUsername: varchar("alias_username", { length: 20 }).notNull(),
    aliasUsernameLower: varchar("alias_username_lower", { length: 20 }).notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("username_aliases_account_id_idx").on(table.accountId)]
);

export const inviteCodes = pgTable(
  "invite_codes",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    codeHash: varchar("code_hash", { length: 64 }).notNull().unique(),
    codePreview: varchar("code_preview", { length: 24 }).notNull(),
    note: varchar("note", { length: 160 }).notNull().default(""),
    createdByAccountId: integer("created_by_account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    usedByAccountId: integer("used_by_account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("invite_codes_created_at_idx").on(table.createdAt),
    index("invite_codes_used_by_idx").on(table.usedByAccountId),
  ]
);

export const emailDomainAllowlist = pgTable("email_domain_allowlist", {
  id: serial("id").primaryKey(),
  normalizedDomain: varchar("normalized_domain", { length: 253 }).notNull().unique(),
  isEnabled: boolean("is_enabled").notNull().default(true),
  allowSubdomains: boolean("allow_subdomains").notNull().default(false),
  note: text("note").notNull().default(""),
  createdByAccountId: integer("created_by_account_id").references(() => accounts.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const emailDomainAllowlistAudits = pgTable(
  "email_domain_allowlist_audits",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    action: varchar("action", { length: 32 }).notNull(),
    normalizedDomain: varchar("normalized_domain", { length: 253 }).notNull(),
    actorAccountId: integer("actor_account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
    actorLabel: varchar("actor_label", { length: 128 }).notNull(),
    source: varchar("source", { length: 32 }).notNull(),
    beforeState: jsonb("before_state").$type<Record<string, unknown> | null>(),
    afterState: jsonb("after_state").$type<Record<string, unknown> | null>(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("email_allowlist_audits_domain_idx").on(table.normalizedDomain, table.createdAt),
    index("email_allowlist_audits_created_idx").on(table.createdAt),
  ]
);

export const setupBootstrapTokens = pgTable(
  "setup_bootstrap_tokens",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    issuedBy: varchar("issued_by", { length: 128 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    consumedByAccountId: integer("consumed_by_account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("setup_bootstrap_tokens_expires_idx").on(table.expiresAt)]
);

export const accountAvatars = pgTable("account_avatars", {
  accountId: integer("account_id")
    .primaryKey()
    .references(() => accounts.id, { onDelete: "cascade" }),
  version: varchar("version", { length: 16 }).notNull(),
  contentType: varchar("content_type", { length: 32 }).notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  dataBase64: text("data_base64").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type AccountRow = typeof accounts.$inferSelect;
export type AccountAvatarRow = typeof accountAvatars.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type AuthTokenRow = typeof authTokens.$inferSelect;
export type OAuthIdentityRow = typeof oauthIdentities.$inferSelect;
export type UsernameAliasRow = typeof usernameAliases.$inferSelect;
export type InviteCodeRow = typeof inviteCodes.$inferSelect;
export type EmailDomainAllowlistRow = typeof emailDomainAllowlist.$inferSelect;
export type EmailDomainAllowlistAuditRow = typeof emailDomainAllowlistAudits.$inferSelect;
export type SetupBootstrapTokenRow = typeof setupBootstrapTokens.$inferSelect;
