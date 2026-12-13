ALTER TABLE "content_pieces" ADD COLUMN "assignee_id" uuid;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "assignee_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "assignee_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "assignee_id" uuid;--> statement-breakpoint
ALTER TABLE "content_pieces" ADD CONSTRAINT "content_pieces_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_pieces_assignee_idx" ON "content_pieces" USING btree ("workspace_id","assignee_id");--> statement-breakpoint
CREATE INDEX "meetings_assignee_idx" ON "meetings" USING btree ("workspace_id","assignee_id");--> statement-breakpoint
CREATE INDEX "projects_assignee_idx" ON "projects" USING btree ("workspace_id","assignee_id");--> statement-breakpoint
CREATE INDEX "tasks_assignee_idx" ON "tasks" USING btree ("workspace_id","assignee_id");