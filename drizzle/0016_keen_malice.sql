CREATE TABLE "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"recipient_account_id" integer NOT NULL,
	"type" varchar(32) NOT NULL,
	"actor_account_id" integer,
	"topic_public_id" varchar(12),
	"reply_public_id" varchar(12),
	"floor" integer,
	"aggregate_key" varchar(128),
	"aggregate_count" integer DEFAULT 1 NOT NULL,
	"title" varchar(200) DEFAULT '' NOT NULL,
	"excerpt" text DEFAULT '' NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_recipient_aggregate_uq" ON "notifications" USING btree ("recipient_account_id","aggregate_key") WHERE "notifications"."aggregate_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "notifications_recipient_id_idx" ON "notifications" USING btree ("recipient_account_id","id");--> statement-breakpoint
CREATE INDEX "notifications_recipient_read_idx" ON "notifications" USING btree ("recipient_account_id","read_at");