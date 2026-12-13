CREATE TABLE "pipeline_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"kind" text DEFAULT 'open' NOT NULL,
	"chance" integer DEFAULT 0 NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pipeline_stages" ADD CONSTRAINT "pipeline_stages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pipeline_stages_ws_key_idx" ON "pipeline_stages" USING btree ("workspace_id","key");--> statement-breakpoint
CREATE INDEX "pipeline_stages_ws_idx" ON "pipeline_stages" USING btree ("workspace_id","position");--> statement-breakpoint
ALTER TABLE "pipeline_stages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pipeline_stages" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "pipeline_stages" USING (current_setting('app.bypass_rls', true) = 'on' OR "workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR "workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);
