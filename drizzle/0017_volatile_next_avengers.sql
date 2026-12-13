CREATE TABLE "moderation_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"actor_account_id" integer NOT NULL,
	"actor_role" varchar(16) NOT NULL,
	"action" varchar(48) NOT NULL,
	"target_type" varchar(24) NOT NULL,
	"target_public_id" varchar(32) NOT NULL,
	"node_id" integer,
	"before_state" text DEFAULT '' NOT NULL,
	"after_state" text DEFAULT '' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderation_logs_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "node_moderators" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"node_id" integer NOT NULL,
	"granted_by_account_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"reporter_account_id" integer NOT NULL,
	"target_type" varchar(16) NOT NULL,
	"target_public_id" varchar(12) NOT NULL,
	"node_id" integer,
	"reason" text NOT NULL,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"handled_by_account_id" integer,
	"resolution_note" text DEFAULT '' NOT NULL,
	"handled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reports_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "muted_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "is_pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "moderation_logs_target_idx" ON "moderation_logs" USING btree ("target_type","target_public_id");--> statement-breakpoint
CREATE INDEX "moderation_logs_actor_created_idx" ON "moderation_logs" USING btree ("actor_account_id","created_at");--> statement-breakpoint
CREATE INDEX "moderation_logs_created_idx" ON "moderation_logs" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "node_moderators_account_node_uq" ON "node_moderators" USING btree ("account_id","node_id");--> statement-breakpoint
CREATE INDEX "node_moderators_account_idx" ON "node_moderators" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "reports_status_created_idx" ON "reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "reports_target_idx" ON "reports" USING btree ("target_type","target_public_id");