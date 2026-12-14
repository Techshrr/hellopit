CREATE TABLE "merchant_applications" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"merchant_id" integer NOT NULL,
	"applicant_account_id" integer NOT NULL,
	"merchant_type" varchar(16) NOT NULL,
	"status" varchar(24) NOT NULL,
	"submitted_jurisdiction" varchar(2),
	"summary_note" text DEFAULT '' NOT NULL,
	"reviewer_notes" text DEFAULT '' NOT NULL,
	"rejection_reason" text DEFAULT '' NOT NULL,
	"allow_reapply" boolean DEFAULT true NOT NULL,
	"submitted_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchant_applications_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "merchant_evidence_access_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"evidence_id" integer NOT NULL,
	"actor_account_id" integer NOT NULL,
	"access_reason" text NOT NULL,
	"accessed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchant_evidence_access_logs_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "merchant_evidences" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"merchant_id" integer NOT NULL,
	"application_id" integer NOT NULL,
	"uploaded_by_account_id" integer NOT NULL,
	"evidence_type" varchar(32) NOT NULL,
	"bucket_scope" varchar(32) DEFAULT 'private_evidence' NOT NULL,
	"object_key" varchar(255) NOT NULL,
	"mime_type" varchar(64) NOT NULL,
	"size_bytes" integer NOT NULL,
	"ciphertext_sha256" varchar(64) NOT NULL,
	"iv_hex" varchar(32) NOT NULL,
	"auth_tag_hex" varchar(32) NOT NULL,
	"retention_until" timestamp with time zone NOT NULL,
	"purged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchant_evidences_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "merchant_evidences_object_key_unique" UNIQUE("object_key")
);
--> statement-breakpoint
CREATE TABLE "merchant_verification_cases" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"merchant_id" integer NOT NULL,
	"application_id" integer NOT NULL,
	"reviewer_account_id" integer NOT NULL,
	"decision" varchar(24) NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"valid_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchant_verification_cases_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "expiring_reminder_for_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "merchant_applications" ADD CONSTRAINT "merchant_applications_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."merchants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_evidence_access_logs" ADD CONSTRAINT "merchant_evidence_access_logs_evidence_id_merchant_evidences_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."merchant_evidences"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_evidences" ADD CONSTRAINT "merchant_evidences_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."merchants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_evidences" ADD CONSTRAINT "merchant_evidences_application_id_merchant_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."merchant_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_verification_cases" ADD CONSTRAINT "merchant_verification_cases_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."merchants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_verification_cases" ADD CONSTRAINT "merchant_verification_cases_application_id_merchant_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."merchant_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "merchant_applications_merchant_status_idx" ON "merchant_applications" USING btree ("merchant_id","status");--> statement-breakpoint
CREATE INDEX "merchant_evidence_access_ev_idx" ON "merchant_evidence_access_logs" USING btree ("evidence_id","accessed_at");--> statement-breakpoint
CREATE INDEX "merchant_evidences_app_idx" ON "merchant_evidences" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "merchant_evidences_retention_idx" ON "merchant_evidences" USING btree ("purged_at","retention_until");--> statement-breakpoint
CREATE INDEX "merchant_verification_cases_app_idx" ON "merchant_verification_cases" USING btree ("application_id","created_at");