DROP INDEX "ai_changes_owner_idx";--> statement-breakpoint
DROP INDEX "api_tokens_owner_idx";--> statement-breakpoint
DROP INDEX "attachments_owner_idx";--> statement-breakpoint
DROP INDEX "checkins_owner_date_idx";--> statement-breakpoint
DROP INDEX "clients_owner_name_idx";--> statement-breakpoint
DROP INDEX "content_hooks_owner_idx";--> statement-breakpoint
DROP INDEX "content_owner_idx";--> statement-breakpoint
DROP INDEX "content_resources_owner_idx";--> statement-breakpoint
DROP INDEX "content_signals_owner_idx";--> statement-breakpoint
DROP INDEX "content_templates_owner_idx";--> statement-breakpoint
DROP INDEX "content_wins_owner_idx";--> statement-breakpoint
DROP INDEX "deals_owner_stage_idx";--> statement-breakpoint
DROP INDEX "decisions_owner_idx";--> statement-breakpoint
DROP INDEX "expenses_owner_idx";--> statement-breakpoint
DROP INDEX "focus_waits_owner_idx";--> statement-breakpoint
DROP INDEX "follow_ups_owner_due_idx";--> statement-breakpoint
DROP INDEX "goals_owner_period_idx";--> statement-breakpoint
DROP INDEX "invoices_owner_number_idx";--> statement-breakpoint
DROP INDEX "notifications_owner_idx";--> statement-breakpoint
DROP INDEX "payments_owner_idx";--> statement-breakpoint
DROP INDEX "process_templates_owner_idx";--> statement-breakpoint
DROP INDEX "projects_owner_status_idx";--> statement-breakpoint
DROP INDEX "retainers_owner_idx";--> statement-breakpoint
DROP INDEX "reviews_owner_period_idx";--> statement-breakpoint
DROP INDEX "tasks_owner_idx";--> statement-breakpoint
DROP INDEX "templates_owner_idx";--> statement-breakpoint
DROP INDEX "time_owner_idx";--> statement-breakpoint
DROP INDEX "vault_owner_idx";--> statement-breakpoint
DROP INDEX "vault_log_owner_idx";--> statement-breakpoint
DROP INDEX "work_types_owner_idx";--> statement-breakpoint
DROP INDEX "content_run_idx";--> statement-breakpoint
DROP INDEX "content_signals_external_idx";--> statement-breakpoint
DROP INDEX "notifications_dedupe_idx";--> statement-breakpoint
DROP INDEX "tasks_planned_idx";--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_changes" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "api_tokens" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "checkins" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "content_ctas" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "content_hooks" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "content_pieces" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "content_resources" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "content_signals" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "content_stat_snapshots" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "content_stats" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "content_templates" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "content_wins_findings" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "content_wins_snapshots" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "document_versions" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "focus_waits" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "milestones" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "oauth_codes" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "process_templates" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "project_activity" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "project_revenue" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "project_rules" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "project_stages" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "retainers" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "rule_runs" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "script_versions" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "template_stage_tasks" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "template_stages" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "templates" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "time_entries" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "vault_items" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "vault_log" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "work_types" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_changes" ADD CONSTRAINT "ai_changes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_ctas" ADD CONSTRAINT "content_ctas_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_hooks" ADD CONSTRAINT "content_hooks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_pieces" ADD CONSTRAINT "content_pieces_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_resources" ADD CONSTRAINT "content_resources_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_signals" ADD CONSTRAINT "content_signals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_stat_snapshots" ADD CONSTRAINT "content_stat_snapshots_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_stats" ADD CONSTRAINT "content_stats_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_templates" ADD CONSTRAINT "content_templates_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_wins_findings" ADD CONSTRAINT "content_wins_findings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_wins_snapshots" ADD CONSTRAINT "content_wins_snapshots_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "focus_waits" ADD CONSTRAINT "focus_waits_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_codes" ADD CONSTRAINT "oauth_codes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "process_templates" ADD CONSTRAINT "process_templates_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_activity" ADD CONSTRAINT "project_activity_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_revenue" ADD CONSTRAINT "project_revenue_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_rules" ADD CONSTRAINT "project_rules_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_stages" ADD CONSTRAINT "project_stages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retainers" ADD CONSTRAINT "retainers_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_runs" ADD CONSTRAINT "rule_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "script_versions" ADD CONSTRAINT "script_versions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_stage_tasks" ADD CONSTRAINT "template_stage_tasks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_stages" ADD CONSTRAINT "template_stages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_items" ADD CONSTRAINT "vault_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_log" ADD CONSTRAINT "vault_log_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_types" ADD CONSTRAINT "work_types_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activities_ws_idx" ON "activities" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "ai_changes_ws_idx" ON "ai_changes" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "api_tokens_ws_idx" ON "api_tokens" USING btree ("workspace_id","owner_id");--> statement-breakpoint
CREATE INDEX "attachments_ws_idx" ON "attachments" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "checkins_ws_date_idx" ON "checkins" USING btree ("workspace_id","owner_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "clients_ws_name_idx" ON "clients" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
CREATE INDEX "content_ctas_ws_idx" ON "content_ctas" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "content_hooks_ws_idx" ON "content_hooks" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "content_ws_idx" ON "content_pieces" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "content_resources_ws_idx" ON "content_resources" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "content_signals_ws_idx" ON "content_signals" USING btree ("workspace_id","status","times_seen");--> statement-breakpoint
CREATE INDEX "content_stat_snapshots_ws_idx" ON "content_stat_snapshots" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "content_stats_ws_idx" ON "content_stats" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "content_templates_ws_idx" ON "content_templates" USING btree ("workspace_id","kind");--> statement-breakpoint
CREATE INDEX "content_wins_findings_ws_idx" ON "content_wins_findings" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "content_wins_ws_idx" ON "content_wins_snapshots" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "deals_ws_stage_idx" ON "deals" USING btree ("workspace_id","stage");--> statement-breakpoint
CREATE INDEX "decisions_ws_idx" ON "decisions" USING btree ("workspace_id","decided_on");--> statement-breakpoint
CREATE INDEX "document_versions_ws_idx" ON "document_versions" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "documents_ws_idx" ON "documents" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "expenses_ws_idx" ON "expenses" USING btree ("workspace_id","spent_on");--> statement-breakpoint
CREATE INDEX "focus_waits_ws_idx" ON "focus_waits" USING btree ("workspace_id","owner_id","started_at");--> statement-breakpoint
CREATE INDEX "follow_ups_ws_due_idx" ON "follow_ups" USING btree ("workspace_id","due_on");--> statement-breakpoint
CREATE INDEX "goals_ws_period_idx" ON "goals" USING btree ("workspace_id","period","period_start");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_ws_number_idx" ON "invoices" USING btree ("workspace_id","number");--> statement-breakpoint
CREATE INDEX "meetings_ws_idx" ON "meetings" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "milestones_ws_idx" ON "milestones" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "notifications_ws_idx" ON "notifications" USING btree ("workspace_id","owner_id","read_at","created_at");--> statement-breakpoint
CREATE INDEX "oauth_codes_ws_idx" ON "oauth_codes" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "payments_ws_idx" ON "payments" USING btree ("workspace_id","paid_on");--> statement-breakpoint
CREATE INDEX "process_templates_ws_idx" ON "process_templates" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "project_activity_ws_idx" ON "project_activity" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "project_revenue_ws_idx" ON "project_revenue" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "project_rules_ws_idx" ON "project_rules" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "project_stages_ws_idx" ON "project_stages" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "projects_ws_status_idx" ON "projects" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "retainers_ws_idx" ON "retainers" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_ws_period_idx" ON "reviews" USING btree ("workspace_id","owner_id","period","period_start");--> statement-breakpoint
CREATE INDEX "rule_runs_ws_idx" ON "rule_runs" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "script_versions_ws_idx" ON "script_versions" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "tasks_ws_idx" ON "tasks" USING btree ("workspace_id","done");--> statement-breakpoint
CREATE INDEX "template_stage_tasks_ws_idx" ON "template_stage_tasks" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "template_stages_ws_idx" ON "template_stages" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "templates_ws_idx" ON "templates" USING btree ("workspace_id","kind");--> statement-breakpoint
CREATE INDEX "time_ws_idx" ON "time_entries" USING btree ("workspace_id","started_at");--> statement-breakpoint
CREATE INDEX "vault_ws_idx" ON "vault_items" USING btree ("workspace_id","deal_id");--> statement-breakpoint
CREATE INDEX "vault_log_ws_idx" ON "vault_log" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "work_types_ws_idx" ON "work_types" USING btree ("workspace_id","position");--> statement-breakpoint
CREATE INDEX "content_run_idx" ON "content_pieces" USING btree ("workspace_id","run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "content_signals_external_idx" ON "content_signals" USING btree ("workspace_id","source","external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_dedupe_idx" ON "notifications" USING btree ("workspace_id","owner_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "tasks_planned_idx" ON "tasks" USING btree ("workspace_id","planned_on");--> statement-breakpoint
--> statement-breakpoint
-- Backfill (docs/tenancy.md): rows with an owner go to the owner's personal workspace,
-- child rows to their parent's. Then the column becomes required.
UPDATE "ai_changes" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "api_tokens" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "attachments" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "checkins" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "clients" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "content_hooks" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "content_pieces" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "content_resources" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "content_signals" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "content_templates" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "content_wins_snapshots" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "deals" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "decisions" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "documents" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "expenses" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "focus_waits" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "follow_ups" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "goals" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "invoices" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "notifications" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "oauth_codes" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "payments" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "process_templates" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "project_revenue" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "project_rules" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "projects" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "retainers" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "reviews" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "tasks" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "templates" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "time_entries" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "vault_items" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "vault_log" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "work_types" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "activities" AS t SET "workspace_id" = p."workspace_id" FROM "deals" p WHERE p."id" = t."deal_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "meetings" AS t SET "workspace_id" = p."workspace_id" FROM "deals" p WHERE p."id" = t."deal_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "milestones" AS t SET "workspace_id" = p."workspace_id" FROM "deals" p WHERE p."id" = t."deal_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "content_stat_snapshots" AS t SET "workspace_id" = p."workspace_id" FROM "content_pieces" p WHERE p."id" = t."piece_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "content_stats" AS t SET "workspace_id" = p."workspace_id" FROM "content_pieces" p WHERE p."id" = t."piece_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "script_versions" AS t SET "workspace_id" = p."workspace_id" FROM "content_pieces" p WHERE p."id" = t."piece_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "content_wins_findings" AS t SET "workspace_id" = p."workspace_id" FROM "content_wins_snapshots" p WHERE p."id" = t."snapshot_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "document_versions" AS t SET "workspace_id" = p."workspace_id" FROM "documents" p WHERE p."id" = t."document_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "project_activity" AS t SET "workspace_id" = p."workspace_id" FROM "projects" p WHERE p."id" = t."project_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "project_stages" AS t SET "workspace_id" = p."workspace_id" FROM "projects" p WHERE p."id" = t."project_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "rule_runs" AS t SET "workspace_id" = p."workspace_id" FROM "project_rules" p WHERE p."id" = t."rule_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "template_stages" AS t SET "workspace_id" = p."workspace_id" FROM "process_templates" p WHERE p."id" = t."template_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "template_stage_tasks" AS t SET "workspace_id" = p."workspace_id" FROM "template_stages" p WHERE p."id" = t."stage_id" AND t."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "content_ctas" AS t SET "workspace_id" = COALESCE((SELECT p."workspace_id" FROM "content_pieces" p WHERE p."id" = t."piece_id"), (SELECT r."workspace_id" FROM "content_resources" r WHERE r."id" = t."resource_id")) WHERE t."workspace_id" IS NULL;--> statement-breakpoint
ALTER TABLE "ai_changes" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "api_tokens" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "attachments" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "checkins" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "content_hooks" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "content_pieces" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "content_resources" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "content_signals" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "content_templates" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "content_wins_snapshots" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "deals" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "decisions" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "focus_waits" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "follow_ups" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "goals" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_codes" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "process_templates" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project_revenue" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project_rules" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "retainers" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "reviews" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "templates" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "time_entries" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "vault_items" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "vault_log" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "work_types" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "activities" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "meetings" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "milestones" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "content_stat_snapshots" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "content_stats" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "script_versions" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "content_wins_findings" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "document_versions" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project_activity" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project_stages" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "rule_runs" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "template_stages" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "template_stage_tasks" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "content_ctas" ALTER COLUMN "workspace_id" SET NOT NULL;
