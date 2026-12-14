CREATE TABLE "email_preferences" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"community_activity_enabled" boolean DEFAULT true NOT NULL,
	"trade_updates_enabled" boolean DEFAULT true NOT NULL,
	"product_updates_enabled" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_preferences_account_id_unique" UNIQUE("account_id")
);
--> statement-breakpoint
CREATE TABLE "email_suppressions" (
	"id" serial PRIMARY KEY NOT NULL,
	"email_hash" varchar(64) NOT NULL,
	"email_masked" varchar(128) NOT NULL,
	"reason" varchar(32) NOT NULL,
	"provider_detail" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_suppressions_email_hash_unique" UNIQUE("email_hash")
);
--> statement-breakpoint
CREATE TABLE "email_unsubscribe_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"account_id" integer NOT NULL,
	"recipient_email_hash" varchar(64) NOT NULL,
	"category" varchar(32) NOT NULL,
	"source" varchar(32) NOT NULL,
	"outcome" varchar(48) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_unsubscribe_logs_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "email_unsubscribe_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"account_id" integer NOT NULL,
	"category" varchar(32) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_unsubscribe_tokens_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "email_unsubscribe_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE INDEX "email_suppressions_active_idx" ON "email_suppressions" USING btree ("active","reason");--> statement-breakpoint
CREATE INDEX "email_unsub_logs_acct_idx" ON "email_unsubscribe_logs" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "email_unsub_tokens_acct_idx" ON "email_unsubscribe_tokens" USING btree ("account_id","category");