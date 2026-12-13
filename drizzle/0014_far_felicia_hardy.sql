CREATE TABLE "trade_details" (
	"id" serial PRIMARY KEY NOT NULL,
	"topic_id" integer NOT NULL,
	"trade_kind" varchar(16) NOT NULL,
	"trade_status" varchar(24) DEFAULT 'Active' NOT NULL,
	"price_amount" varchar(32),
	"currency" varchar(8),
	"is_negotiable" boolean DEFAULT false NOT NULL,
	"contact_info" text,
	"contact_visibility" varchar(16) DEFAULT 'member' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trade_details_topic_id_unique" UNIQUE("topic_id")
);
--> statement-breakpoint
CREATE TABLE "trade_status_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"topic_id" integer NOT NULL,
	"actor_account_id" integer,
	"actor_role" varchar(16) NOT NULL,
	"from_status" varchar(24),
	"to_status" varchar(24) NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trade_details" ADD CONSTRAINT "trade_details_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_status_history" ADD CONSTRAINT "trade_status_history_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trade_details_kind_status_idx" ON "trade_details" USING btree ("trade_kind","trade_status");--> statement-breakpoint
CREATE INDEX "trade_status_history_topic_created_idx" ON "trade_status_history" USING btree ("topic_id","created_at");