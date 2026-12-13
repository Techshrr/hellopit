CREATE TABLE "bookmarks" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"topic_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "topic_ignores" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"topic_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "watches" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"topic_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "bookmarks_account_topic_uq" ON "bookmarks" USING btree ("account_id","topic_id");--> statement-breakpoint
CREATE INDEX "bookmarks_account_created_idx" ON "bookmarks" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "topic_ignores_account_topic_uq" ON "topic_ignores" USING btree ("account_id","topic_id");--> statement-breakpoint
CREATE INDEX "topic_ignores_account_idx" ON "topic_ignores" USING btree ("account_id","topic_id");--> statement-breakpoint
CREATE UNIQUE INDEX "watches_account_topic_uq" ON "watches" USING btree ("account_id","topic_id");--> statement-breakpoint
CREATE INDEX "watches_topic_account_idx" ON "watches" USING btree ("topic_id","account_id");