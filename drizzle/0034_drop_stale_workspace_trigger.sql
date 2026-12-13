-- A database that ran an early draft of 0032 (only "DROP TABLE subscriptions
-- CASCADE") kept the old per-workspace trigger, which still writes
-- subscriptions.workspace_id and breaks every new workspace. 0032 as committed
-- drops it; this clears it where the draft ran. Nothing to do elsewhere.
DROP TRIGGER IF EXISTS "workspaces_subscription" ON "workspaces";--> statement-breakpoint
DROP FUNCTION IF EXISTS "subscription_for_new_workspace"();
