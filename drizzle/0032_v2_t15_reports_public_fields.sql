ALTER TABLE "reports" ADD COLUMN "reporter_party_type" varchar(16);--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "reporter_party_id" integer;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "public_summary" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX "reports_reporter_created_idx" ON "reports" USING btree ("reporter_account_id","created_at");