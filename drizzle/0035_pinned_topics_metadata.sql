ALTER TABLE "topics" ADD COLUMN IF NOT EXISTS "pin_scope" text NOT NULL DEFAULT 'node';
ALTER TABLE "topics" ADD COLUMN IF NOT EXISTS "pin_priority" integer NOT NULL DEFAULT 0;
ALTER TABLE "topics" ADD COLUMN IF NOT EXISTS "pin_expires_at" timestamptz;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'topics_pin_scope_chk') THEN
    ALTER TABLE "topics" ADD CONSTRAINT "topics_pin_scope_chk" CHECK ("pin_scope" IN ('global', 'node')) NOT VALID;
  END IF;
END $$;
