CREATE TABLE "waitlist_emails" (
	"email" text PRIMARY KEY NOT NULL,
	"source" text DEFAULT 'mystore' NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "trial_ends_at" timestamp with time zone;--> statement-breakpoint
-- One trial per person (P5.3). The first workspace someone creates starts their
-- trial: 30 days if their email is on the waitlist, else 7. Every workspace they
-- create after that shares the same end, so none of them starts a new trial.
CREATE OR REPLACE FUNCTION "subscription_for_new_workspace"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prev text := current_setting('app.bypass_rls', true);
  ends timestamptz;
  owner_email text;
BEGIN
  IF NEW."created_by" IS NOT NULL THEN
    SELECT "trial_ends_at", "email" INTO ends, owner_email FROM "users" WHERE "id" = NEW."created_by";
    IF ends IS NULL THEN
      ends := now() + CASE WHEN EXISTS (SELECT 1 FROM "waitlist_emails" WHERE "email" = lower(owner_email)) THEN interval '30 days' ELSE interval '7 days' END;
      UPDATE "users" SET "trial_ends_at" = ends WHERE "id" = NEW."created_by";
    END IF;
  ELSE
    ends := now() + interval '7 days';
  END IF;
  PERFORM set_config('app.bypass_rls', 'on', true);
  INSERT INTO "subscriptions" ("workspace_id", "plan", "seats", "status", "trial_ends_at")
  VALUES (NEW."id", CASE WHEN NEW."kind" = 'team' THEN 'team' ELSE 'pro' END, CASE WHEN NEW."kind" = 'team' THEN 2 ELSE 1 END, 'trialing', ends)
  ON CONFLICT ("workspace_id") DO NOTHING;
  PERFORM set_config('app.bypass_rls', coalesce(prev, ''), true);
  RETURN NEW;
END $$;--> statement-breakpoint
-- People who already have workspaces: their trial is the earliest one they got.
SET LOCAL app.bypass_rls = 'on';--> statement-breakpoint
UPDATE "users" u SET "trial_ends_at" = t.ends
FROM (SELECT w."created_by" AS uid, min(s."trial_ends_at") AS ends FROM "workspaces" w JOIN "subscriptions" s ON s."workspace_id" = w."id" WHERE w."created_by" IS NOT NULL GROUP BY w."created_by") t
WHERE u."id" = t.uid AND u."trial_ends_at" IS NULL;
