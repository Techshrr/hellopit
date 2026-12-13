CREATE TABLE "search_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"doc_type" varchar(16) NOT NULL,
	"doc_public_id" varchar(12) NOT NULL,
	"topic_public_id" varchar(12) NOT NULL,
	"floor" integer,
	"node_slug" varchar(64) NOT NULL,
	"author_username_lower" varchar(20),
	"author_display_name" varchar(64) DEFAULT '' NOT NULL,
	"topic_type" varchar(16) DEFAULT 'discussion' NOT NULL,
	"trade_status" varchar(24),
	"title" text DEFAULT '' NOT NULL,
	"body_plain" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "search_documents_doc_type_public_id_uq" ON "search_documents" USING btree ("doc_type","doc_public_id");--> statement-breakpoint
CREATE INDEX "search_documents_topic_public_id_idx" ON "search_documents" USING btree ("topic_public_id");--> statement-breakpoint
CREATE INDEX "search_documents_node_slug_idx" ON "search_documents" USING btree ("node_slug");--> statement-breakpoint
CREATE INDEX "search_documents_author_lower_idx" ON "search_documents" USING btree ("author_username_lower");--> statement-breakpoint
CREATE INDEX "search_documents_topic_type_trade_idx" ON "search_documents" USING btree ("topic_type","trade_status");