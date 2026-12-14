CREATE TABLE "privacy_export_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"privacy_request_id" integer NOT NULL,
	"account_id" integer NOT NULL,
	"status" varchar(24) NOT NULL,
	"bundle_json" text,
	"bundle_sha256" varchar(64),
	"expires_at" timestamp with time zone,
	"downloaded_at" timestamp with time zone,
	"error_message" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "privacy_export_jobs_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "privacy_export_jobs_privacy_request_id_unique" UNIQUE("privacy_request_id")
);
--> statement-breakpoint
CREATE TABLE "privacy_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"requester_account_id" integer,
	"requester_email_hash" varchar(64) NOT NULL,
	"requester_email_masked" varchar(128) NOT NULL,
	"requester_email_allowlisted" boolean DEFAULT false NOT NULL,
	"request_type" varchar(24) NOT NULL,
	"status" varchar(32) NOT NULL,
	"delivery_channel" varchar(36) NOT NULL,
	"verification_token_hash" varchar(64),
	"verification_expires_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"country_code" varchar(2),
	"locale" varchar(16) DEFAULT 'zh-CN' NOT NULL,
	"sla_due_at" timestamp with time zone,
	"details" text DEFAULT '' NOT NULL,
	"resolution_summary" text DEFAULT '' NOT NULL,
	"internal_notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "privacy_requests_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "retention_rules" (
	"rule_key" varchar(64) PRIMARY KEY NOT NULL,
	"category" varchar(48) NOT NULL,
	"retention_days" integer,
	"legal_basis" varchar(64) NOT NULL,
	"deletion_strategy" varchar(48) NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "privacy_export_jobs" ADD CONSTRAINT "privacy_export_jobs_privacy_request_id_privacy_requests_id_fk" FOREIGN KEY ("privacy_request_id") REFERENCES "public"."privacy_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "privacy_export_jobs_acct_status_idx" ON "privacy_export_jobs" USING btree ("account_id","status");--> statement-breakpoint
CREATE INDEX "privacy_requests_acct_idx" ON "privacy_requests" USING btree ("requester_account_id","created_at");--> statement-breakpoint
CREATE INDEX "privacy_requests_status_sla_idx" ON "privacy_requests" USING btree ("status","sla_due_at");--> statement-breakpoint
CREATE INDEX "privacy_requests_email_hash_idx" ON "privacy_requests" USING btree ("requester_email_hash","created_at");