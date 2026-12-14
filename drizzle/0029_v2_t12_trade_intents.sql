CREATE TABLE "trade_intent_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"intent_id" integer NOT NULL,
	"from_status" varchar(24),
	"to_status" varchar(24) NOT NULL,
	"actor_account_id" integer,
	"actor_party_type" varchar(16),
	"actor_party_id" integer,
	"reason" text DEFAULT '' NOT NULL,
	"transaction_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trade_intents" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"trade_topic_id" integer NOT NULL,
	"topic_public_id" varchar(12) NOT NULL,
	"trade_kind" varchar(16) NOT NULL,
	"poster_party_type" varchar(16) NOT NULL,
	"poster_party_id" integer NOT NULL,
	"poster_account_id" integer NOT NULL,
	"requester_party_type" varchar(16) NOT NULL,
	"requester_party_id" integer NOT NULL,
	"requester_actor_account_id" integer NOT NULL,
	"buyer_party_type" varchar(16) NOT NULL,
	"buyer_party_id" integer NOT NULL,
	"seller_party_type" varchar(16) NOT NULL,
	"seller_party_id" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"status" varchar(24) DEFAULT 'Pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by_account_id" integer,
	"decision_reason" text DEFAULT '' NOT NULL,
	"transaction_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trade_intents_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "trade_intents_no_same_party_chk" CHECK ("trade_intents"."buyer_party_type" <> "trade_intents"."seller_party_type" OR "trade_intents"."buyer_party_id" <> "trade_intents"."seller_party_id"),
	CONSTRAINT "trade_intents_kind_chk" CHECK ("trade_intents"."trade_kind" IN ('sell', 'service', 'buy')),
	CONSTRAINT "trade_intents_status_chk" CHECK ("trade_intents"."status" IN ('Pending', 'Accepted', 'Declined', 'Withdrawn', 'Expired', 'ClosedByTopic'))
);
--> statement-breakpoint
CREATE TABLE "trade_transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"trade_topic_id" integer NOT NULL,
	"topic_public_id" varchar(12) NOT NULL,
	"trade_intent_id" integer NOT NULL,
	"trade_kind" varchar(16) NOT NULL,
	"buyer_party_type" varchar(16) NOT NULL,
	"buyer_party_id" integer NOT NULL,
	"seller_party_type" varchar(16) NOT NULL,
	"seller_party_id" integer NOT NULL,
	"opened_by_account_id" integer NOT NULL,
	"price_amount_snapshot" numeric(20, 8),
	"currency_snapshot" varchar(3),
	"is_negotiable_snapshot" boolean DEFAULT false NOT NULL,
	"status" varchar(24) DEFAULT 'InProgress' NOT NULL,
	"last_meaningful_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by_party_type" varchar(16),
	"cancelled_by_party_id" integer,
	"cancelled_by_account_id" integer,
	"cancel_reason" text DEFAULT '' NOT NULL,
	"expired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trade_transactions_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "trade_transactions_trade_intent_id_unique" UNIQUE("trade_intent_id"),
	CONSTRAINT "trade_transactions_no_same_party_chk" CHECK ("trade_transactions"."buyer_party_type" <> "trade_transactions"."seller_party_type" OR "trade_transactions"."buyer_party_id" <> "trade_transactions"."seller_party_id"),
	CONSTRAINT "trade_transactions_status_chk" CHECK ("trade_transactions"."status" IN ('InProgress', 'CompletionPending', 'Completed', 'Cancelled', 'Expired'))
);
--> statement-breakpoint
ALTER TABLE "trade_intent_events" ADD CONSTRAINT "trade_intent_events_intent_id_trade_intents_id_fk" FOREIGN KEY ("intent_id") REFERENCES "public"."trade_intents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_transactions" ADD CONSTRAINT "trade_transactions_trade_intent_id_trade_intents_id_fk" FOREIGN KEY ("trade_intent_id") REFERENCES "public"."trade_intents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trade_intent_events_intent_idx" ON "trade_intent_events" USING btree ("intent_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "trade_intents_pending_party_uq" ON "trade_intents" USING btree ("trade_topic_id","requester_party_type","requester_party_id") WHERE "trade_intents"."status" = 'Pending';--> statement-breakpoint
CREATE UNIQUE INDEX "trade_intents_transaction_id_uq" ON "trade_intents" USING btree ("transaction_id") WHERE "trade_intents"."transaction_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "trade_intents_topic_status_idx" ON "trade_intents" USING btree ("trade_topic_id","status","created_at");--> statement-breakpoint
CREATE INDEX "trade_intents_requester_idx" ON "trade_intents" USING btree ("requester_party_type","requester_party_id","status","created_at");--> statement-breakpoint
CREATE INDEX "trade_intents_poster_idx" ON "trade_intents" USING btree ("poster_party_type","poster_party_id","status","created_at");--> statement-breakpoint
CREATE INDEX "trade_intents_pending_exp_idx" ON "trade_intents" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "trade_transactions_topic_status_idx" ON "trade_transactions" USING btree ("trade_topic_id","status");--> statement-breakpoint
CREATE INDEX "trade_transactions_buyer_idx" ON "trade_transactions" USING btree ("buyer_party_type","buyer_party_id","status");--> statement-breakpoint
CREATE INDEX "trade_transactions_seller_idx" ON "trade_transactions" USING btree ("seller_party_type","seller_party_id","status");--> statement-breakpoint
CREATE INDEX "trade_transactions_inactivity_idx" ON "trade_transactions" USING btree ("status","last_meaningful_activity_at");--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_trade_intent_events_mutation"()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'trade_intent_events is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'trade_intent_events_immutable_trg'
  ) THEN
    CREATE TRIGGER "trade_intent_events_immutable_trg"
    BEFORE UPDATE OR DELETE ON "trade_intent_events"
    FOR EACH ROW
    EXECUTE FUNCTION "public"."prevent_trade_intent_events_mutation"();
  END IF;
END $$;