CREATE TABLE "appends" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(12) NOT NULL,
	"target_type" varchar(16) NOT NULL,
	"target_id" integer NOT NULL,
	"author_account_id" integer NOT NULL,
	"seq" integer NOT NULL,
	"body_markdown" text NOT NULL,
	"body_html" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appends_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "appends_target_seq_uq" ON "appends" USING btree ("target_type","target_id","seq");--> statement-breakpoint
CREATE INDEX "appends_target_idx" ON "appends" USING btree ("target_type","target_id","seq");