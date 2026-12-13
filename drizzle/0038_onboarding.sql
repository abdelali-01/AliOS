ALTER TABLE "settings" ADD COLUMN "work_kind" text;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "onboarding" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "sidebar" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "onboarded_at" timestamp with time zone;--> statement-breakpoint
-- Everyone who signed up before first-run setup existed has already found their way: never send them to /welcome. users is an account table (no RLS).
UPDATE "users" SET "onboarded_at" = now() WHERE "onboarded_at" IS NULL;
