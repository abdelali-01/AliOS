CREATE TABLE "user_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"google_refresh_token" text,
	"google_email" text,
	"google_calendar_id" text DEFAULT 'primary' NOT NULL,
	"focus_goal_minutes" integer DEFAULT 240 NOT NULL,
	"focus_weekdays_only" boolean DEFAULT true NOT NULL,
	"focus_block_minutes" integer DEFAULT 50 NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"theme" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- A person's own preferences (Google Calendar, Focus) move out of the workspace's settings, before those columns go.
INSERT INTO "user_settings" ("user_id", "google_refresh_token", "google_email", "google_calendar_id", "focus_goal_minutes", "focus_weekdays_only", "focus_block_minutes", "updated_at")
SELECT "owner_id", "google_refresh_token", "google_email", "google_calendar_id", "focus_goal_minutes", "focus_weekdays_only", "focus_block_minutes", "updated_at" FROM "settings"
ON CONFLICT ("user_id") DO NOTHING;--> statement-breakpoint
-- Settings are now keyed by the workspace (0003 filled workspace_id in).
ALTER TABLE "settings" DROP CONSTRAINT IF EXISTS "settings_pkey";--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_workspace_id_unique";--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_owner_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "settings" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD PRIMARY KEY ("workspace_id");--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "owner_id";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "google_refresh_token";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "google_email";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "google_calendar_id";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "focus_goal_minutes";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "focus_weekdays_only";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "focus_block_minutes";
