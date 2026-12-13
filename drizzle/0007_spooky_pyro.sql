CREATE TABLE "topics" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"node_id" integer NOT NULL,
	"author_account_id" integer NOT NULL,
	"title" varchar(160) NOT NULL,
	"body_markdown" text NOT NULL,
	"body_html" text NOT NULL,
	"topic_type" varchar(16) DEFAULT 'discussion' NOT NULL,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"is_locked" boolean DEFAULT false NOT NULL,
	"is_sunk" boolean DEFAULT false NOT NULL,
	"max_floor" integer DEFAULT 0 NOT NULL,
	"reply_count" integer DEFAULT 0 NOT NULL,
	"upvote_count" integer DEFAULT 0 NOT NULL,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "topics_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE INDEX "topics_status_active_idx" ON "topics" USING btree ("status","last_active_at","id");--> statement-breakpoint
CREATE INDEX "topics_status_created_idx" ON "topics" USING btree ("status","created_at","id");--> statement-breakpoint
CREATE INDEX "topics_node_status_active_idx" ON "topics" USING btree ("node_id","status","last_active_at","id");--> statement-breakpoint
CREATE INDEX "topics_author_created_idx" ON "topics" USING btree ("author_account_id","created_at");