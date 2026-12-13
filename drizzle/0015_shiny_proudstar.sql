DROP INDEX "search_documents_topic_type_trade_idx";--> statement-breakpoint
ALTER TABLE "search_documents" ADD COLUMN "trade_kind" varchar(16);--> statement-breakpoint
CREATE INDEX "search_documents_topic_type_trade_idx" ON "search_documents" USING btree ("topic_type","trade_kind","trade_status");