CREATE TABLE "merchant_reputation_stats" (
	"merchant_id" integer PRIMARY KEY NOT NULL,
	"total_published_count" integer DEFAULT 0 NOT NULL,
	"positive_count" integer DEFAULT 0 NOT NULL,
	"neutral_count" integer DEFAULT 0 NOT NULL,
	"negative_count" integer DEFAULT 0 NOT NULL,
	"weighted_positive_score" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"weighted_total_score" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"positive_rate_percent" numeric(5, 2) DEFAULT '0.00' NOT NULL,
	"reputation_badge_level" varchar(24) DEFAULT 'insufficient' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trade_reviews" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"transaction_id" integer NOT NULL,
	"reviewer_party_type" varchar(16) NOT NULL,
	"reviewer_party_id" integer NOT NULL,
	"reviewer_actor_account_id" integer NOT NULL,
	"reviewee_party_type" varchar(16) NOT NULL,
	"reviewee_party_id" integer NOT NULL,
	"sentiment" varchar(16) NOT NULL,
	"comment" text NOT NULL,
	"visibility_status" varchar(24) DEFAULT 'blind_pending' NOT NULL,
	"blind_reveal_deadline" timestamp with time zone NOT NULL,
	"published_at" timestamp with time zone,
	"weight_factor" numeric(4, 2) DEFAULT '1.00' NOT NULL,
	"reply_body" text,
	"reply_actor_account_id" integer,
	"replied_at" timestamp with time zone,
	"moderated_reason" text DEFAULT '' NOT NULL,
	"moderated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trade_reviews_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "trade_reviews_sentiment_chk" CHECK ("trade_reviews"."sentiment" IN ('positive', 'neutral', 'negative')),
	CONSTRAINT "trade_reviews_visibility_chk" CHECK ("trade_reviews"."visibility_status" IN ('blind_pending', 'published', 'moderation_hidden', 'purged'))
);
--> statement-breakpoint
ALTER TABLE "trade_reviews" ADD CONSTRAINT "trade_reviews_transaction_id_trade_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."trade_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "trade_reviews_tx_reviewer_uq" ON "trade_reviews" USING btree ("transaction_id","reviewer_party_type","reviewer_party_id");--> statement-breakpoint
CREATE INDEX "trade_reviews_blind_deadline_idx" ON "trade_reviews" USING btree ("visibility_status","blind_reveal_deadline");--> statement-breakpoint
CREATE INDEX "trade_reviews_reviewee_vis_idx" ON "trade_reviews" USING btree ("reviewee_party_type","reviewee_party_id","visibility_status","published_at");--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_trade_reviews_delete"()
RETURNS TRIGGER AS $$
BEGIN
  IF (OLD.visibility_status <> 'purged' OR TG_OP = 'DELETE') THEN
    RAISE EXCEPTION 'trade_reviews records cannot be physically deleted; use moderation_hidden or purged';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'trade_reviews_no_delete_trg'
  ) THEN
    CREATE TRIGGER "trade_reviews_no_delete_trg"
    BEFORE DELETE ON "trade_reviews"
    FOR EACH ROW
    EXECUTE FUNCTION "public"."prevent_trade_reviews_delete"();
  END IF;
END $$;