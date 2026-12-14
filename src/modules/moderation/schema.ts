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

export const reports = pgTable(
  "reports",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    reporterAccountId: integer("reporter_account_id").notNull(),
    reporterPartyType: varchar("reporter_party_type", { length: 16 }),
    reporterPartyId: integer("reporter_party_id"),
    targetType: varchar("target_type", { length: 32 }).notNull(),
    targetPublicId: varchar("target_public_id", { length: 32 }).notNull(),
    nodeId: integer("node_id"),
    category: varchar("category", { length: 48 }),
    relatedTopicPublicId: varchar("related_topic_public_id", { length: 12 }),
    relatedMerchantPublicId: varchar("related_merchant_public_id", { length: 12 }),
    reporterVisibleStatus: varchar("reporter_visible_status", { length: 32 }),
    publicSummary: text("public_summary").notNull().default(""),
    reason: text("reason").notNull(),
    status: varchar("status", { length: 24 }).notNull().default("pending"),
    handledByAccountId: integer("handled_by_account_id"),
    resolutionNote: text("resolution_note").notNull().default(""),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("reports_status_created_idx").on(table.status, table.createdAt),
    index("reports_target_idx").on(table.targetType, table.targetPublicId),
    index("reports_reporter_created_idx").on(table.reporterAccountId, table.createdAt),
  ]
);

/**
 * 不可篡改追加式社区治理审计日志：仅支持 INSERT，严禁提供任何 UPDATE / DELETE 接口。
 */
export const moderationLogs = pgTable(
  "moderation_logs",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    actorAccountId: integer("actor_account_id").notNull(),
    actorRole: varchar("actor_role", { length: 16 }).notNull(),
    action: varchar("action", { length: 48 }).notNull(),
    targetType: varchar("target_type", { length: 32 }).notNull(),
    targetPublicId: varchar("target_public_id", { length: 32 }).notNull(),
    nodeId: integer("node_id"),
    beforeState: text("before_state").notNull().default(""),
    afterState: text("after_state").notNull().default(""),
    reason: text("reason").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("moderation_logs_target_idx").on(table.targetType, table.targetPublicId),
    index("moderation_logs_actor_created_idx").on(table.actorAccountId, table.createdAt),
    index("moderation_logs_created_idx").on(table.createdAt),
  ]
);

/**
 * 节点级 Moderator 授权边界表：若 Moderator 在此表有记录，仅可在授权 Node 内治理。
 */
export const nodeModerators = pgTable(
  "node_moderators",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id").notNull(),
    nodeId: integer("node_id").notNull(),
    grantedByAccountId: integer("granted_by_account_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("node_moderators_account_node_uq").on(table.accountId, table.nodeId),
    index("node_moderators_account_idx").on(table.accountId),
  ]
);

/**
 * 法定及隐私物理清除墓碑清单：仅存非敏感定位元数据与备份重放策略，供滚动备份恢复时二次清除使用。
 */
export const purgeTombstones = pgTable(
  "purge_tombstones",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    targetType: varchar("target_type", { length: 32 }).notNull(),
    targetPublicId: varchar("target_public_id", { length: 32 }).notNull(),
    targetInternalId: integer("target_internal_id").notNull(),
    reasonCode: varchar("reason_code", { length: 64 }).notNull(),
    purgedByAccountId: integer("purged_by_account_id").notNull(),
    backupReplayPolicy: varchar("backup_replay_policy", { length: 64 })
      .notNull()
      .default("rolling_backup_expiry_and_replay_purge"),
    purgedAt: timestamp("purged_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("purge_tombstones_target_idx").on(table.targetType, table.targetPublicId),
  ]
);

export type ReportRow = typeof reports.$inferSelect;
export type ModerationLogRow = typeof moderationLogs.$inferSelect;
export type NodeModeratorRow = typeof nodeModerators.$inferSelect;
export type PurgeTombstoneRow = typeof purgeTombstones.$inferSelect;
