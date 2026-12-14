CREATE TABLE "jurisdiction_policies" (
	"country_code" varchar(2) PRIMARY KEY NOT NULL,
	"individual_merchant_enabled" boolean DEFAULT false NOT NULL,
	"business_merchant_enabled" boolean DEFAULT false NOT NULL,
	"trade_enabled" boolean DEFAULT false NOT NULL,
	"minimum_age" integer,
	"privacy_request_sla_days" integer,
	"notes" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
