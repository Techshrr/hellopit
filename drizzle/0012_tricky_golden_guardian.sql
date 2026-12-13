ALTER TABLE "accounts" ADD COLUMN "manual_trust_level_reason" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "manual_trust_level_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "hot_score" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "topics_status_hot_idx" ON "topics" USING btree ("status","hot_score","id");