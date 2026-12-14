CREATE TABLE "trade_contact_disclosures" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"transaction_id" integer NOT NULL,
	"discloser_party_type" varchar(16) NOT NULL,
	"discloser_party_id" integer NOT NULL,
	"discloser_actor_account_id" integer NOT NULL,
	"recipient_party_type" varchar(16) NOT NULL,
	"recipient_party_id" integer NOT NULL,
	"channel_type" varchar(24) NOT NULL,
	"contact_value" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_account_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trade_contact_disclosures_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "trade_contact_disclosures_channel_chk" CHECK ("trade_contact_disclosures"."channel_type" IN ('email', 'telegram', 'whatsapp', 'phone', 'other'))
);
--> statement-breakpoint
CREATE TABLE "trade_progress_updates" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"transaction_id" integer NOT NULL,
	"author_party_type" varchar(16) NOT NULL,
	"author_party_id" integer NOT NULL,
	"author_actor_account_id" integer NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trade_progress_updates_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
ALTER TABLE "trade_contact_disclosures" ADD CONSTRAINT "trade_contact_disclosures_transaction_id_trade_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."trade_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_progress_updates" ADD CONSTRAINT "trade_progress_updates_transaction_id_trade_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."trade_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trade_contact_disclosures_tx_idx" ON "trade_contact_disclosures" USING btree ("transaction_id","created_at");--> statement-breakpoint
CREATE INDEX "trade_progress_updates_tx_idx" ON "trade_progress_updates" USING btree ("transaction_id","created_at");--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_trade_progress_updates_mutation"()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'trade_progress_updates is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'trade_progress_updates_immutable_trg'
  ) THEN
    CREATE TRIGGER "trade_progress_updates_immutable_trg"
    BEFORE UPDATE OR DELETE ON "trade_progress_updates"
    FOR EACH ROW
    EXECUTE FUNCTION "public"."prevent_trade_progress_updates_mutation"();
  END IF;
END $$;