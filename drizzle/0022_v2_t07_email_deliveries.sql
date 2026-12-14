CREATE TABLE "email_deliveries" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"outbox_event_id" integer,
	"idempotency_key" varchar(160) NOT NULL,
	"event_type" varchar(96) NOT NULL,
	"template_id" varchar(96) NOT NULL,
	"category" varchar(32) NOT NULL,
	"delivery_path" varchar(16) NOT NULL,
	"recipient_account_id" integer,
	"recipient_email_hash" varchar(64) NOT NULL,
	"recipient_email_masked" varchar(128) NOT NULL,
	"effective_locale" varchar(16) NOT NULL,
	"fallback_used" boolean DEFAULT false NOT NULL,
	"status" varchar(32) NOT NULL,
	"provider_message_id" varchar(160),
	"error_code" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "email_deliveries_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "email_deliveries_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE INDEX "email_deliveries_event_idx" ON "email_deliveries" USING btree ("event_type","created_at");--> statement-breakpoint
CREATE INDEX "email_deliveries_status_idx" ON "email_deliveries" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "email_deliveries_recipient_hash_idx" ON "email_deliveries" USING btree ("recipient_email_hash","created_at");