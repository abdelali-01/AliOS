-- Outbound pipeline (P4.5). Outbound stage keys start with "outbound_"; no
-- stage could be outbound before this, so an existing key with that prefix
-- (a stage someone named "Outbound …") is renamed "in_…" on both the stage
-- and its leads, to stay inbound.
SET LOCAL app.bypass_rls = 'on';--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "origin" text DEFAULT 'inbound' NOT NULL;--> statement-breakpoint
UPDATE "deals" SET "stage" = 'in_' || "stage" WHERE "stage" LIKE 'outbound\_%';--> statement-breakpoint
UPDATE "pipeline_stages" SET "key" = 'in_' || "key" WHERE "key" LIKE 'outbound\_%';
