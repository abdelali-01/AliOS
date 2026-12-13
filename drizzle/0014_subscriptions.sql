CREATE TABLE "subscriptions" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"plan" text DEFAULT 'pro' NOT NULL,
	"period" text DEFAULT 'month' NOT NULL,
	"status" text DEFAULT 'trialing' NOT NULL,
	"seats" integer DEFAULT 1 NOT NULL,
	"trial_ends_at" timestamp with time zone,
	"current_period_end" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "subscriptions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- Members read their workspace's row; only billing code (app.bypass_rls) writes it.
CREATE POLICY "workspace_read" ON "subscriptions" FOR SELECT USING (current_setting('app.bypass_rls', true) = 'on' OR "workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "billing_write" ON "subscriptions" FOR ALL USING (current_setting('app.bypass_rls', true) = 'on') WITH CHECK (current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
-- Every workspace gets its subscription row the moment it exists (P5.2): a
-- 7-day trial on Pro, or Team with 2 seats for a team workspace. The trial
-- rules (P5.3) adjust it afterwards. Bypass is switched on for the insert only.
CREATE OR REPLACE FUNCTION "subscription_for_new_workspace"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prev text := current_setting('app.bypass_rls', true);
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  INSERT INTO "subscriptions" ("workspace_id", "plan", "seats", "status", "trial_ends_at")
  VALUES (NEW."id", CASE WHEN NEW."kind" = 'team' THEN 'team' ELSE 'pro' END, CASE WHEN NEW."kind" = 'team' THEN 2 ELSE 1 END, 'trialing', now() + interval '7 days')
  ON CONFLICT ("workspace_id") DO NOTHING;
  PERFORM set_config('app.bypass_rls', coalesce(prev, ''), true);
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER "workspaces_subscription" AFTER INSERT ON "workspaces" FOR EACH ROW EXECUTE FUNCTION "subscription_for_new_workspace"();--> statement-breakpoint
-- Workspaces made before billing get the same trial, starting now.
SET LOCAL app.bypass_rls = 'on';--> statement-breakpoint
INSERT INTO "subscriptions" ("workspace_id", "plan", "seats", "status", "trial_ends_at")
SELECT "id", CASE WHEN "kind" = 'team' THEN 'team' ELSE 'pro' END, CASE WHEN "kind" = 'team' THEN 2 ELSE 1 END, 'trialing', now() + interval '7 days' FROM "workspaces"
ON CONFLICT ("workspace_id") DO NOTHING;
