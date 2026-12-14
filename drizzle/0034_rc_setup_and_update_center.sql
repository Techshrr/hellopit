CREATE TABLE "setup_bootstrap_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"issued_by" varchar(128) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"consumed_by_account_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "setup_bootstrap_tokens_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "setup_bootstrap_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "system_maintenance_state" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"run_public_id" varchar(12),
	"enabled_by_account_id" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "system_maintenance_state_singleton_chk" CHECK ("system_maintenance_state"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "system_update_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"from_version" varchar(64) NOT NULL,
	"to_version" varchar(64) NOT NULL,
	"channel" varchar(16) NOT NULL,
	"status" varchar(24) DEFAULT 'queued' NOT NULL,
	"manifest_version" varchar(64) NOT NULL,
	"manifest_sequence" integer DEFAULT 0 NOT NULL,
	"manifest_sha256" varchar(64) NOT NULL,
	"artifact_sha256" varchar(64) NOT NULL,
	"signature_verified" boolean DEFAULT false NOT NULL,
	"checksum_verified" boolean DEFAULT false NOT NULL,
	"backup_path" text DEFAULT '' NOT NULL,
	"previous_version" varchar(64) NOT NULL,
	"preflight_json" jsonb,
	"step_logs_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error_message" text DEFAULT '' NOT NULL,
	"triggered_by_account_id" integer NOT NULL,
	"updater_lock_id" varchar(64),
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "system_update_runs_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "system_update_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"channel" varchar(16) DEFAULT 'stable' NOT NULL,
	"manifest_url" text DEFAULT '' NOT NULL,
	"auto_check_enabled" boolean DEFAULT true NOT NULL,
	"check_interval_hours" integer DEFAULT 12 NOT NULL,
	"last_checked_at" timestamp with time zone,
	"last_check_status" varchar(32) DEFAULT 'never' NOT NULL,
	"last_check_error" text DEFAULT '' NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"next_retry_at" timestamp with time zone,
	"latest_manifest_json" jsonb,
	"updated_by_account_id" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "system_update_settings_singleton_chk" CHECK ("system_update_settings"."id" = 1),
	CONSTRAINT "system_update_settings_channel_chk" CHECK ("system_update_settings"."channel" IN ('stable', 'preview')),
	CONSTRAINT "system_update_settings_interval_chk" CHECK ("system_update_settings"."check_interval_hours" >= 1 AND "system_update_settings"."check_interval_hours" <= 168)
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "is_bootstrap_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "setup_bootstrap_tokens" ADD CONSTRAINT "setup_bootstrap_tokens_consumed_by_account_id_accounts_id_fk" FOREIGN KEY ("consumed_by_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "setup_bootstrap_tokens_expires_idx" ON "setup_bootstrap_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "system_update_runs_single_active_uq" ON "system_update_runs" USING btree ((1)) WHERE "system_update_runs"."status" NOT IN ('succeeded', 'rolled_back', 'failed');--> statement-breakpoint
CREATE INDEX "system_update_runs_created_idx" ON "system_update_runs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "system_update_runs_status_idx" ON "system_update_runs" USING btree ("status");
