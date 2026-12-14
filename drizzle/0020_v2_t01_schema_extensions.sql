ALTER TABLE "moderation_logs" ALTER COLUMN "target_type" SET DATA TYPE varchar(32);--> statement-breakpoint
ALTER TABLE "purge_tombstones" ALTER COLUMN "target_type" SET DATA TYPE varchar(32);--> statement-breakpoint
ALTER TABLE "reports" ALTER COLUMN "target_type" SET DATA TYPE varchar(32);--> statement-breakpoint
ALTER TABLE "reports" ALTER COLUMN "target_public_id" SET DATA TYPE varchar(32);--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "locale" varchar(16) DEFAULT 'zh-CN' NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "time_zone" varchar(64) DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "residence_country_code" varchar(2);--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "author_party_type" varchar(16) DEFAULT 'member' NOT NULL;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "merchant_id" integer;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "category" varchar(48);--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "related_topic_public_id" varchar(12);--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "related_merchant_public_id" varchar(12);--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "reporter_visible_status" varchar(32);--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'topics_author_party_consistency_chk'
  ) THEN
    ALTER TABLE "topics"
      ADD CONSTRAINT "topics_author_party_consistency_chk"
      CHECK (
        ("author_party_type" = 'member' AND "merchant_id" IS NULL)
        OR ("author_party_type" = 'merchant' AND "merchant_id" IS NOT NULL)
      ) NOT VALID;
  END IF;
END $$;