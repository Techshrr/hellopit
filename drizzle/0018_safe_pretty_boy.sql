CREATE TABLE "purge_tombstones" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"target_type" varchar(16) NOT NULL,
	"target_public_id" varchar(32) NOT NULL,
	"target_internal_id" integer NOT NULL,
	"reason_code" varchar(64) NOT NULL,
	"purged_by_account_id" integer NOT NULL,
	"backup_replay_policy" varchar(64) DEFAULT 'rolling_backup_expiry_and_replay_purge' NOT NULL,
	"purged_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purge_tombstones_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE INDEX "purge_tombstones_target_idx" ON "purge_tombstones" USING btree ("target_type","target_public_id");