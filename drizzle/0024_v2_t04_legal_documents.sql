CREATE TABLE "consent_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"account_id" integer,
	"anonymous_subject_hash" varchar(64),
	"consent_category" varchar(32) NOT NULL,
	"granted" boolean NOT NULL,
	"locale" varchar(16) DEFAULT 'zh-CN' NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consent_records_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "legal_acceptances" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"account_id" integer NOT NULL,
	"merchant_id" integer,
	"document_id" integer NOT NULL,
	"document_version_id" integer NOT NULL,
	"doc_type" varchar(48) NOT NULL,
	"version" varchar(32) NOT NULL,
	"locale" varchar(16) NOT NULL,
	"acceptance_type" varchar(32) NOT NULL,
	"action_context" varchar(32) NOT NULL,
	"ip_hash" varchar(64),
	"user_agent_hash" varchar(64),
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "legal_acceptances_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "legal_document_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"document_id" integer NOT NULL,
	"version" varchar(32) NOT NULL,
	"locale" varchar(16) NOT NULL,
	"title" varchar(200) NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"body_markdown" text NOT NULL,
	"content_sha256" varchar(64) NOT NULL,
	"is_major_revision" boolean DEFAULT false NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_by_account_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "legal_document_versions_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "legal_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" varchar(64) NOT NULL,
	"doc_type" varchar(48) NOT NULL,
	"default_title_zh_cn" varchar(160) NOT NULL,
	"required_at_scope" varchar(32) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "legal_documents_slug_unique" UNIQUE("slug"),
	CONSTRAINT "legal_documents_doc_type_unique" UNIQUE("doc_type")
);
--> statement-breakpoint
ALTER TABLE "legal_acceptances" ADD CONSTRAINT "legal_acceptances_document_id_legal_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."legal_documents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_acceptances" ADD CONSTRAINT "legal_acceptances_document_version_id_legal_document_versions_id_fk" FOREIGN KEY ("document_version_id") REFERENCES "public"."legal_document_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_document_versions" ADD CONSTRAINT "legal_document_versions_document_id_legal_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."legal_documents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consent_records_acct_cat_idx" ON "consent_records" USING btree ("account_id","consent_category","recorded_at");--> statement-breakpoint
CREATE UNIQUE INDEX "legal_acceptances_acct_ver_uq" ON "legal_acceptances" USING btree ("account_id","document_version_id") WHERE "legal_acceptances"."merchant_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "legal_acceptances_acct_merch_ver_uq" ON "legal_acceptances" USING btree ("account_id","merchant_id","document_version_id") WHERE "legal_acceptances"."merchant_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "legal_acceptances_acct_doc_idx" ON "legal_acceptances" USING btree ("account_id","doc_type","accepted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "legal_doc_versions_doc_ver_loc_uq" ON "legal_document_versions" USING btree ("document_id","version","locale");--> statement-breakpoint
CREATE INDEX "legal_doc_versions_doc_effective_idx" ON "legal_document_versions" USING btree ("document_id","locale","effective_at");--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_legal_document_version_mutation"()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'legal_document_versions are immutable once published and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'legal_doc_versions_immutable_trg'
  ) THEN
    CREATE TRIGGER "legal_doc_versions_immutable_trg"
    BEFORE UPDATE OR DELETE ON "legal_document_versions"
    FOR EACH ROW
    EXECUTE FUNCTION "public"."prevent_legal_document_version_mutation"();
  END IF;
END $$;