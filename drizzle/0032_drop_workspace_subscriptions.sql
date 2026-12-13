-- Plans move from workspaces to people (Ali, 2026-11-29): 0033 rebuilds the
-- table keyed by user. Nothing to carry over before launch. The per-workspace
-- trigger goes with the table it filled.
DROP TRIGGER IF EXISTS "workspaces_subscription" ON "workspaces";--> statement-breakpoint
DROP FUNCTION IF EXISTS "subscription_for_new_workspace"();--> statement-breakpoint
DROP TABLE "subscriptions" CASCADE;
