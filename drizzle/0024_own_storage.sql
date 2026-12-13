CREATE TABLE "workspace_storage" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"endpoint" text NOT NULL,
	"region" text NOT NULL,
	"bucket" text NOT NULL,
	"account_id" text,
	"access_key_id" text NOT NULL,
	"secret_access_key" text NOT NULL,
	"key_hint" text NOT NULL,
	"status" text DEFAULT 'moving_in' NOT NULL,
	"last_error" text,
	"connected_by" uuid,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "location" text DEFAULT 'managed' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_storage" ADD CONSTRAINT "workspace_storage_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_storage" ADD CONSTRAINT "workspace_storage_connected_by_users_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Workspace data: the same row-level security as every other workspace table (0005).
-- Members read it too (their uploads go to the bucket); only owners and admins change it (app/actions/storage.ts).
ALTER TABLE "workspace_storage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace_storage" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "workspace_storage" USING (current_setting('app.bypass_rls', true) = 'on' OR "workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR "workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);
