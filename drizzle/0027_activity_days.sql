CREATE TABLE "activity_days" (
	"workspace_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"day" date NOT NULL,
	"active_minutes" integer DEFAULT 0 NOT NULL,
	"last_ping_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activity_days_workspace_id_owner_id_day_pk" PRIMARY KEY("workspace_id","owner_id","day")
);
--> statement-breakpoint
ALTER TABLE "activity_days" ADD CONSTRAINT "activity_days_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_days" ADD CONSTRAINT "activity_days_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_days_owner_idx" ON "activity_days" USING btree ("owner_id","day");--> statement-breakpoint
-- One person's time in one workspace: the same row-level security as every other workspace table (0005).
ALTER TABLE "activity_days" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "activity_days" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "activity_days" USING (current_setting('app.bypass_rls', true) = 'on' OR "workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR "workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);
