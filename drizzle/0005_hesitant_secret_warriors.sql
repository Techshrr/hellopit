CREATE TABLE "username_aliases" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"alias_username" varchar(20) NOT NULL,
	"alias_username_lower" varchar(20) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "username_aliases_alias_username_lower_unique" UNIQUE("alias_username_lower")
);
--> statement-breakpoint
ALTER TABLE "username_aliases" ADD CONSTRAINT "username_aliases_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "username_aliases_account_id_idx" ON "username_aliases" USING btree ("account_id");