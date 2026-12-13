ALTER TABLE "settings" ADD COLUMN "work_fields" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "work_field_other" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "team_size" text;