import { sql } from "drizzle-orm";
import {
  boolean,
  check,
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

export type UpdateChannel = "stable" | "preview";

export type UpdateRunStatus =
  | "queued"
  | "preflight"
  | "backing_up"
  | "downloading"
  | "verifying"
  | "maintenance"
  | "switching"
  | "migrating"
  | "health_checking"
  | "succeeded"
  | "rolling_back"
  | "rolled_back"
  | "failed";

export interface UpdateStepLogEntry {
  step: string;
  status: "ok" | "warn" | "error";
  detail: string;
  at: string;
}

export const systemUpdateSettings = pgTable(
  "system_update_settings",
  {
    id: integer("id").primaryKey().default(1),
    channel: varchar("channel", { length: 16 }).notNull().default("stable"),
    manifestUrl: text("manifest_url").notNull().default(""),
    autoCheckEnabled: boolean("auto_check_enabled").notNull().default(true),
    checkIntervalHours: integer("check_interval_hours").notNull().default(12),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastCheckStatus: varchar("last_check_status", { length: 32 }).notNull().default("never"),
    lastCheckError: text("last_check_error").notNull().default(""),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    latestManifestJson: jsonb("latest_manifest_json").$type<Record<string, unknown> | null>(),
    updatedByAccountId: integer("updated_by_account_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("system_update_settings_singleton_chk", sql`${table.id} = 1`),
    check("system_update_settings_channel_chk", sql`${table.channel} IN ('stable', 'preview')`),
    check(
      "system_update_settings_interval_chk",
      sql`${table.checkIntervalHours} >= 1 AND ${table.checkIntervalHours} <= 168`
    ),
  ]
);

export const systemUpdateRuns = pgTable(
  "system_update_runs",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    fromVersion: varchar("from_version", { length: 64 }).notNull(),
    toVersion: varchar("to_version", { length: 64 }).notNull(),
    channel: varchar("channel", { length: 16 }).notNull(),
    status: varchar("status", { length: 24 }).notNull().default("queued"),
    manifestVersion: varchar("manifest_version", { length: 64 }).notNull(),
    manifestSequence: integer("manifest_sequence").notNull().default(0),
    manifestSha256: varchar("manifest_sha256", { length: 64 }).notNull(),
    artifactSha256: varchar("artifact_sha256", { length: 64 }).notNull(),
    signatureVerified: boolean("signature_verified").notNull().default(false),
    checksumVerified: boolean("checksum_verified").notNull().default(false),
    backupPath: text("backup_path").notNull().default(""),
    previousVersion: varchar("previous_version", { length: 64 }).notNull(),
    preflightJson: jsonb("preflight_json").$type<Record<string, unknown> | null>(),
    stepLogsJson: jsonb("step_logs_json").$type<UpdateStepLogEntry[]>().notNull().default([]),
    errorMessage: text("error_message").notNull().default(""),
    triggeredByAccountId: integer("triggered_by_account_id").notNull(),
    updaterLockId: varchar("updater_lock_id", { length: 64 }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("system_update_runs_single_active_uq")
      .on(sql`(1)`)
      .where(sql`${table.status} NOT IN ('succeeded', 'rolled_back', 'failed')`),
    index("system_update_runs_created_idx").on(table.createdAt),
    index("system_update_runs_status_idx").on(table.status),
  ]
);

export const systemMaintenanceState = pgTable(
  "system_maintenance_state",
  {
    id: integer("id").primaryKey().default(1),
    enabled: boolean("enabled").notNull().default(false),
    reason: text("reason").notNull().default(""),
    runPublicId: varchar("run_public_id", { length: 12 }),
    enabledByAccountId: integer("enabled_by_account_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("system_maintenance_state_singleton_chk", sql`${table.id} = 1`)]
);

export type SystemUpdateSettingsRow = typeof systemUpdateSettings.$inferSelect;
export type SystemUpdateRunRow = typeof systemUpdateRuns.$inferSelect;
export type SystemMaintenanceStateRow = typeof systemMaintenanceState.$inferSelect;
