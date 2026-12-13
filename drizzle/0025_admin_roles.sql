ALTER TABLE "users" ADD COLUMN "admin_role" text;--> statement-breakpoint
-- P7.7: every existing platform admin becomes an owner (only owners grant admin).
UPDATE "users" SET "admin_role" = 'owner' WHERE "platform_admin" = true;
