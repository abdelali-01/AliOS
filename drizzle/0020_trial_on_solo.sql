ALTER TABLE "subscriptions" ALTER COLUMN "plan" SET DEFAULT 'solo';--> statement-breakpoint
-- A personal workspace's trial runs on Solo (Ali, 2026-11-25): Pro is the upgrade.
-- Same as 0015 otherwise: one trial per person, 30 days for the waitlist, else 7.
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
  VALUES (NEW."id", CASE WHEN NEW."kind" = 'team' THEN 'team' ELSE 'solo' END, CASE WHEN NEW."kind" = 'team' THEN 2 ELSE 1 END, 'trialing', ends)
  ON CONFLICT ("workspace_id") DO NOTHING;
  PERFORM set_config('app.bypass_rls', coalesce(prev, ''), true);
  RETURN NEW;
END $$;--> statement-breakpoint
-- Personal workspaces still on their trial move to Solo with it (no paying customers yet).
SET LOCAL app.bypass_rls = 'on';--> statement-breakpoint
UPDATE "subscriptions" s SET "plan" = 'solo', "updated_at" = now()
FROM "workspaces" w
WHERE w."id" = s."workspace_id" AND w."kind" = 'personal' AND s."status" = 'trialing' AND s."plan" = 'pro';
