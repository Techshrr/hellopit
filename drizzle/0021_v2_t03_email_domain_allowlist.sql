CREATE TABLE "email_domain_allowlist" (
	"id" serial PRIMARY KEY NOT NULL,
	"normalized_domain" varchar(253) NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"allow_subdomains" boolean DEFAULT false NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_by_account_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_domain_allowlist_normalized_domain_unique" UNIQUE("normalized_domain")
);
--> statement-breakpoint
CREATE TABLE "email_domain_allowlist_audits" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"action" varchar(32) NOT NULL,
	"normalized_domain" varchar(253) NOT NULL,
	"actor_account_id" integer,
	"actor_label" varchar(128) NOT NULL,
	"source" varchar(32) NOT NULL,
	"before_state" jsonb,
	"after_state" jsonb,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_domain_allowlist_audits_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
ALTER TABLE "email_domain_allowlist" ADD CONSTRAINT "email_domain_allowlist_created_by_account_id_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_domain_allowlist_audits" ADD CONSTRAINT "email_domain_allowlist_audits_actor_account_id_accounts_id_fk" FOREIGN KEY ("actor_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_allowlist_audits_domain_idx" ON "email_domain_allowlist_audits" USING btree ("normalized_domain","created_at");--> statement-breakpoint
CREATE INDEX "email_allowlist_audits_created_idx" ON "email_domain_allowlist_audits" USING btree ("created_at");--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_email_allowlist_audit_mutation"()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.actor_account_id IS NOT NULL
     AND NEW.actor_account_id IS NULL
     AND NEW.id IS NOT DISTINCT FROM OLD.id
     AND NEW.public_id IS NOT DISTINCT FROM OLD.public_id
     AND NEW.action IS NOT DISTINCT FROM OLD.action
     AND NEW.normalized_domain IS NOT DISTINCT FROM OLD.normalized_domain
     AND NEW.actor_label IS NOT DISTINCT FROM OLD.actor_label
     AND NEW.source IS NOT DISTINCT FROM OLD.source
     AND NEW.before_state IS NOT DISTINCT FROM OLD.before_state
     AND NEW.after_state IS NOT DISTINCT FROM OLD.after_state
     AND NEW.reason IS NOT DISTINCT FROM OLD.reason
     AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'email_domain_allowlist_audits is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'email_allowlist_audits_immutable_trg'
  ) THEN
    CREATE TRIGGER "email_allowlist_audits_immutable_trg"
    BEFORE UPDATE OR DELETE ON "email_domain_allowlist_audits"
    FOR EACH ROW
    EXECUTE FUNCTION "public"."prevent_email_allowlist_audit_mutation"();
  END IF;
END $$;