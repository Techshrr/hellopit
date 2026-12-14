CREATE TABLE "trade_completion_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"transaction_id" integer NOT NULL,
	"claimant_party_type" varchar(16) NOT NULL,
	"claimant_party_id" integer NOT NULL,
	"claimant_actor_account_id" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"status" varchar(24) DEFAULT 'Pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"responded_at" timestamp with time zone,
	"responder_party_type" varchar(16),
	"responder_party_id" integer,
	"responder_actor_account_id" integer,
	"response_reason" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trade_completion_claims_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "trade_completion_claims_status_chk" CHECK ("trade_completion_claims"."status" IN ('Pending', 'Confirmed', 'Withdrawn', 'Rejected', 'TimedOut'))
);
--> statement-breakpoint
CREATE TABLE "trade_transaction_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"transaction_id" integer NOT NULL,
	"from_status" varchar(24),
	"to_status" varchar(24) NOT NULL,
	"event_type" varchar(48) NOT NULL,
	"actor_account_id" integer,
	"actor_party_type" varchar(16),
	"actor_party_id" integer,
	"reason" text DEFAULT '' NOT NULL,
	"claim_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trade_completion_claims" ADD CONSTRAINT "trade_completion_claims_transaction_id_trade_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."trade_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_transaction_events" ADD CONSTRAINT "trade_transaction_events_transaction_id_trade_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."trade_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "trade_completion_claims_pending_tx_uq" ON "trade_completion_claims" USING btree ("transaction_id") WHERE "trade_completion_claims"."status" = 'Pending';--> statement-breakpoint
CREATE INDEX "trade_completion_claims_tx_idx" ON "trade_completion_claims" USING btree ("transaction_id","created_at");--> statement-breakpoint
CREATE INDEX "trade_completion_claims_exp_idx" ON "trade_completion_claims" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "trade_transaction_events_tx_idx" ON "trade_transaction_events" USING btree ("transaction_id","created_at");--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_trade_transaction_events_mutation"()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'trade_transaction_events is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'trade_transaction_events_immutable_trg'
  ) THEN
    CREATE TRIGGER "trade_transaction_events_immutable_trg"
    BEFORE UPDATE OR DELETE ON "trade_transaction_events"
    FOR EACH ROW
    EXECUTE FUNCTION "public"."prevent_trade_transaction_events_mutation"();
  END IF;
END $$;