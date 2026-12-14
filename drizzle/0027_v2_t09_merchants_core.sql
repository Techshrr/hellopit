CREATE TABLE "individual_merchant_identities" (
	"merchant_id" integer PRIMARY KEY NOT NULL,
	"owner_account_id" integer NOT NULL,
	"natural_person_fingerprint_hash" varchar(64) NOT NULL,
	"hmac_key_version" integer NOT NULL,
	"identity_country_code" varchar(2) NOT NULL,
	"identity_doc_type" varchar(32) NOT NULL,
	"provider_name" varchar(64) DEFAULT 'manual_hmac' NOT NULL,
	"provider_subject_token" varchar(160),
	"provider_reference_id" varchar(160),
	"identity_status" varchar(24) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "individual_merchant_identities_natural_person_fingerprint_hash_unique" UNIQUE("natural_person_fingerprint_hash")
);
--> statement-breakpoint
CREATE TABLE "merchant_member_invitations" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"merchant_id" integer NOT NULL,
	"invited_email_lower" varchar(255) NOT NULL,
	"role" varchar(24) NOT NULL,
	"invited_by_account_id" integer NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by_account_id" integer,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchant_member_invitations_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "merchant_member_invitations_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "merchant_memberships" (
	"id" serial PRIMARY KEY NOT NULL,
	"merchant_id" integer NOT NULL,
	"account_id" integer NOT NULL,
	"role" varchar(24) NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"invited_by_account_id" integer,
	"accepted_legal_version_id" integer,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "merchant_ownership_transfers" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"merchant_id" integer NOT NULL,
	"from_owner_account_id" integer NOT NULL,
	"to_member_account_id" integer NOT NULL,
	"downgrade_previous_owner_to" varchar(24) DEFAULT 'trade_manager' NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"status" varchar(24) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchant_ownership_transfers_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "merchant_ownership_transfers_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "merchant_status_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"merchant_id" integer NOT NULL,
	"from_status" varchar(24),
	"to_status" varchar(24) NOT NULL,
	"actor_account_id" integer,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchant_status_history_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "merchants" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"merchant_type" varchar(16) NOT NULL,
	"operating_status" varchar(24) NOT NULL,
	"display_name" varchar(100) NOT NULL,
	"slug" varchar(64) NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"logo_asset_id" integer,
	"verification_country_code" varchar(2),
	"registration_country_code" varchar(2),
	"operating_country_code" varchar(2),
	"legal_name" varchar(160) DEFAULT '' NOT NULL,
	"public_website_url" varchar(255),
	"public_support_url" varchar(255),
	"public_contact_info" text DEFAULT '' NOT NULL,
	"show_public_contact_info" boolean DEFAULT false NOT NULL,
	"badge_scope" varchar(32) DEFAULT 'none' NOT NULL,
	"verified_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchants_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "merchants_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "individual_merchant_identities" ADD CONSTRAINT "individual_merchant_identities_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."merchants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_member_invitations" ADD CONSTRAINT "merchant_member_invitations_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."merchants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_memberships" ADD CONSTRAINT "merchant_memberships_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."merchants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_ownership_transfers" ADD CONSTRAINT "merchant_ownership_transfers_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."merchants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_status_history" ADD CONSTRAINT "merchant_status_history_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."merchants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "individual_identities_provider_subject_uq" ON "individual_merchant_identities" USING btree ("provider_name","provider_subject_token") WHERE "individual_merchant_identities"."provider_subject_token" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "individual_identities_owner_acct_idx" ON "individual_merchant_identities" USING btree ("owner_account_id");--> statement-breakpoint
CREATE INDEX "merchant_invites_merchant_email_idx" ON "merchant_member_invitations" USING btree ("merchant_id","invited_email_lower");--> statement-breakpoint
CREATE UNIQUE INDEX "merchant_memberships_merchant_acct_uq" ON "merchant_memberships" USING btree ("merchant_id","account_id");--> statement-breakpoint
CREATE INDEX "merchant_memberships_acct_status_idx" ON "merchant_memberships" USING btree ("account_id","status","role");--> statement-breakpoint
CREATE INDEX "merchant_transfers_merchant_status_idx" ON "merchant_ownership_transfers" USING btree ("merchant_id","status");--> statement-breakpoint
CREATE INDEX "merchant_status_history_merchant_created_idx" ON "merchant_status_history" USING btree ("merchant_id","created_at");--> statement-breakpoint
CREATE INDEX "merchants_type_status_idx" ON "merchants" USING btree ("merchant_type","operating_status");--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_merchant_status_history_mutation"()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'merchant_status_history is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'merchant_status_history_immutable_trg'
  ) THEN
    CREATE TRIGGER "merchant_status_history_immutable_trg"
    BEFORE UPDATE OR DELETE ON "merchant_status_history"
    FOR EACH ROW
    EXECUTE FUNCTION "public"."prevent_merchant_status_history_mutation"();
  END IF;
END $$;