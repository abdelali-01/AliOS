CREATE TABLE "subscriptions" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"plan" text DEFAULT 'solo' NOT NULL,
	"period" text DEFAULT 'month' NOT NULL,
	"status" text DEFAULT 'trialing' NOT NULL,
	"seats" integer DEFAULT 1 NOT NULL,
	"trial_ends_at" timestamp with time zone,
	"current_period_end" timestamp with time zone,
	"discount_pct" integer,
	"discount_until" timestamp with time zone,
	"custom_price" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "billing_payments" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "billed_to" uuid;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_payments" ADD CONSTRAINT "billing_payments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_billed_to_users_id_fk" FOREIGN KEY ("billed_to") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspaces_billed_to_idx" ON "workspaces" ("billed_to");--> statement-breakpoint
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "subscriptions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- Members read the row of the person their workspace is billed to; only
-- billing code (app.bypass_rls) writes. workspaces has no RLS of its own.
CREATE POLICY "workspace_read" ON "subscriptions" FOR SELECT USING (current_setting('app.bypass_rls', true) = 'on' OR "user_id" = (SELECT w."billed_to" FROM public."workspaces" w WHERE w."id" = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "billing_write" ON "subscriptions" FOR ALL USING (current_setting('app.bypass_rls', true) = 'on') WITH CHECK (current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
-- Every person gets their subscription the moment they exist: a Solo trial,
-- 30 days if their email is on the waitlist, else 7 (same rule as 0015/0020,
-- now from the account instead of the first workspace).
CREATE OR REPLACE FUNCTION "subscription_for_new_user"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prev text := current_setting('app.bypass_rls', true);
  ends timestamptz := NEW."trial_ends_at";
BEGIN
  IF ends IS NULL THEN
    ends := now() + CASE WHEN EXISTS (SELECT 1 FROM "waitlist_emails" WHERE "email" = lower(NEW."email")) THEN interval '30 days' ELSE interval '7 days' END;
    UPDATE "users" SET "trial_ends_at" = ends WHERE "id" = NEW."id";
  END IF;
  PERFORM set_config('app.bypass_rls', 'on', true);
  INSERT INTO "subscriptions" ("user_id", "plan", "seats", "status", "trial_ends_at")
  VALUES (NEW."id", 'solo', 1, 'trialing', ends)
  ON CONFLICT ("user_id") DO NOTHING;
  PERFORM set_config('app.bypass_rls', coalesce(prev, ''), true);
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER "users_subscription" AFTER INSERT ON "users" FOR EACH ROW EXECUTE FUNCTION "subscription_for_new_user"();--> statement-breakpoint
-- A workspace is billed to its creator unless told otherwise.
CREATE OR REPLACE FUNCTION "workspace_billed_to"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."billed_to" IS NULL THEN NEW."billed_to" := NEW."created_by"; END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER "workspaces_billed_to" BEFORE INSERT ON "workspaces" FOR EACH ROW EXECUTE FUNCTION "workspace_billed_to"();--> statement-breakpoint
-- Starting a team during a trial moves that trial to Team, 2 seats (as 0014
-- gave a new team workspace). Paying people buy Team through billing code.
CREATE OR REPLACE FUNCTION "team_trial_for_new_team"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prev text := current_setting('app.bypass_rls', true);
BEGIN
  IF NEW."kind" = 'team' AND NEW."billed_to" IS NOT NULL THEN
    PERFORM set_config('app.bypass_rls', 'on', true);
    UPDATE "subscriptions" SET "plan" = 'team', "seats" = greatest("seats", 2), "updated_at" = now()
    WHERE "user_id" = NEW."billed_to" AND "status" = 'trialing' AND "plan" <> 'team';
    PERFORM set_config('app.bypass_rls', coalesce(prev, ''), true);
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER "workspaces_team_trial" AFTER INSERT ON "workspaces" FOR EACH ROW EXECUTE FUNCTION "team_trial_for_new_team"();--> statement-breakpoint
-- What's there already: every workspace billed to its creator (or a personal
-- one's owner), every person on a trial from their account's trial date.
SET LOCAL app.bypass_rls = 'on';--> statement-breakpoint
UPDATE "workspaces" w SET "billed_to" = coalesce(w."created_by", (SELECT m."user_id" FROM "memberships" m WHERE m."workspace_id" = w."id" AND m."role" = 'owner' ORDER BY m."created_at" LIMIT 1));--> statement-breakpoint
INSERT INTO "subscriptions" ("user_id", "plan", "seats", "status", "trial_ends_at")
SELECT u."id",
  CASE WHEN EXISTS (SELECT 1 FROM "workspaces" w WHERE w."billed_to" = u."id" AND w."kind" = 'team' AND w."deleted_at" IS NULL) THEN 'team' ELSE 'solo' END,
  -- Seats: at least Team's 2, and never fewer than the people already in their team.
  CASE WHEN EXISTS (SELECT 1 FROM "workspaces" w WHERE w."billed_to" = u."id" AND w."kind" = 'team' AND w."deleted_at" IS NULL)
    THEN greatest(2, (SELECT max((SELECT count(*) FROM "memberships" m WHERE m."workspace_id" = w."id")) FROM "workspaces" w WHERE w."billed_to" = u."id" AND w."kind" = 'team' AND w."deleted_at" IS NULL))::int
    ELSE 1 END,
  'trialing', coalesce(u."trial_ends_at", now() + interval '7 days')
FROM "users" u
ON CONFLICT ("user_id") DO NOTHING;--> statement-breakpoint
-- Same lock rule as 0022, read from the payer's row: locked once their trial
-- is over, 3 days after their paid period ends, or when billing locks them. A
-- personal workspace stays open while its owner holds a seat on a paid team
-- (and 7 days after, 10 counting grace). lib/standing.ts and lib/coverage.ts
-- are the same rule in TypeScript.
CREATE OR REPLACE FUNCTION "workspace_locked"(ws uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  prev text := current_setting('app.bypass_rls', true);
  result boolean;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT coalesce((
    SELECT (
        s.status = 'locked'
        OR (s.status = 'trialing' AND s.trial_ends_at IS NOT NULL AND s.trial_ends_at < now())
        OR (s.status IN ('active', 'grace') AND s.current_period_end IS NOT NULL AND s.current_period_end + interval '3 days' < now())
      )
      AND NOT (w.kind = 'personal' AND EXISTS (
        SELECT 1
        FROM public.memberships tm
        JOIN public.workspaces tw ON tw.id = tm.workspace_id
        JOIN public.subscriptions ts ON ts.user_id = tw.billed_to
        WHERE tm.user_id = w.billed_to
          AND tw.kind = 'team' AND tw.deleted_at IS NULL
          AND ts.status IN ('active', 'grace')
          AND (ts.current_period_end IS NULL OR ts.current_period_end + interval '10 days' > now())
      ))
    FROM public.workspaces w JOIN public.subscriptions s ON s.user_id = w.billed_to
    WHERE w.id = ws
  ), false) INTO result;
  PERFORM set_config('app.bypass_rls', coalesce(prev, ''), true);
  RETURN result;
END $$;
