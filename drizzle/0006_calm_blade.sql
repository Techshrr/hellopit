CREATE TABLE "media_assets" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"uploader_account_id" integer NOT NULL,
	"storage_key" varchar(255) NOT NULL,
	"url" varchar(512) NOT NULL,
	"content_type" varchar(64) NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"size_bytes" integer NOT NULL,
	"status" varchar(24) DEFAULT 'unreferenced' NOT NULL,
	"referenced_by_type" varchar(32),
	"referenced_by_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "media_assets_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "media_assets_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE INDEX "media_assets_status_created_idx" ON "media_assets" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "media_assets_uploader_created_idx" ON "media_assets" USING btree ("uploader_account_id","created_at");