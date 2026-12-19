ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "avatar_url" varchar(512);

CREATE TABLE IF NOT EXISTS "account_avatars" (
  "account_id" integer PRIMARY KEY REFERENCES "accounts"("id") ON DELETE CASCADE,
  "version" varchar(16) NOT NULL,
  "content_type" varchar(32) NOT NULL,
  "width" integer NOT NULL,
  "height" integer NOT NULL,
  "size_bytes" integer NOT NULL,
  "data_base64" text NOT NULL,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
