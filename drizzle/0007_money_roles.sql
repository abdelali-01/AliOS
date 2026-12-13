-- P3.3: money and the vault are for owners and admins. On these tables the
-- workspace policy (0005) is replaced by one that also needs app.role to be
-- owner or admin, so a member's pages, API calls and MCP tools get none of it.
DROP POLICY "workspace_isolation" ON "invoices";--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "invoices" USING (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin'))) WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin')));
--> statement-breakpoint
DROP POLICY "workspace_isolation" ON "payments";--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "payments" USING (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin'))) WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin')));
--> statement-breakpoint
DROP POLICY "workspace_isolation" ON "milestones";--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "milestones" USING (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin'))) WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin')));
--> statement-breakpoint
DROP POLICY "workspace_isolation" ON "expenses";--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "expenses" USING (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin'))) WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin')));
--> statement-breakpoint
DROP POLICY "workspace_isolation" ON "retainers";--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "retainers" USING (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin'))) WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin')));
--> statement-breakpoint
DROP POLICY "workspace_isolation" ON "project_revenue";--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "project_revenue" USING (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin'))) WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin')));
--> statement-breakpoint
DROP POLICY "workspace_isolation" ON "vault_items";--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "vault_items" USING (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin'))) WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin')));
--> statement-breakpoint
DROP POLICY "workspace_isolation" ON "vault_log";--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "vault_log" USING (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin'))) WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid AND current_setting('app.role', true) IN ('owner', 'admin')));
