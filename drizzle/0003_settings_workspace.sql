ALTER TABLE "settings" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_workspace_id_unique" UNIQUE("workspace_id");--> statement-breakpoint
-- Each owner's settings become their personal workspace's settings.
UPDATE "settings" AS t SET "workspace_id" = (SELECT m."workspace_id" FROM "memberships" m JOIN "workspaces" w ON w."id" = m."workspace_id" WHERE m."user_id" = t."owner_id" AND w."kind" = 'personal' ORDER BY w."created_at" LIMIT 1) WHERE t."workspace_id" IS NULL;
