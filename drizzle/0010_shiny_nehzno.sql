CREATE TABLE "credit_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"delta" integer NOT NULL,
	"reason" varchar(32) NOT NULL,
	"source_type" varchar(32) NOT NULL,
	"source_id" varchar(64) NOT NULL,
	"idempotency_key" varchar(128) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_ledger_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "daily_checkins" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"checkin_date" varchar(10) NOT NULL,
	"credit_awarded" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "upvotes" (
	"id" serial PRIMARY KEY NOT NULL,
	"voter_account_id" integer NOT NULL,
	"target_type" varchar(16) NOT NULL,
	"target_id" integer NOT NULL,
	"target_author_account_id" integer NOT NULL,
	"credit_awarded" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "replies" ADD COLUMN "upvote_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "credit_ledger_account_created_idx" ON "credit_ledger" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_checkins_account_date_uq" ON "daily_checkins" USING btree ("account_id","checkin_date");--> statement-breakpoint
CREATE UNIQUE INDEX "upvotes_voter_target_uq" ON "upvotes" USING btree ("voter_account_id","target_type","target_id");--> statement-breakpoint
CREATE INDEX "upvotes_voter_author_created_idx" ON "upvotes" USING btree ("voter_account_id","target_author_account_id","created_at");