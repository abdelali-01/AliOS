import { canSeePrices } from "../../prices";
import "server-only";
import type { TenantScope } from "../../scope";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { getProjectDetails, listJobActivity, listProjects, stageTasks } from "../../data-projects";
import { listAttachments } from "../../data-attachments";
import { formatDay, formatDateTime, todayISO } from "../../dates";
import { formatMoney } from "../../format";
import { formatDuration } from "../../duration";
import { PROJECT_STATUSES, PROJECT_STATUS_LABEL, type ProjectStatus } from "../../projects";
import { projectHref } from "../../routes";
import * as ops from "../../ops/projects";
import { ADD, CHARACTER_LIMIT, EDIT, READ, UNDO_HINT, auditor, fileLine, json, link, stageNamer, text, uuid, type McpContext } from "../shared";

/** One project's dossier as Markdown, or null when it isn't the owner's. */
export async function projectMarkdown(scope: TenantScope, projectId: string) {
  const stageName = await stageNamer(scope);
  const today = todayISO();
  const p = await getProjectDetails(scope, projectId, today);
  if (!p) return null;
  const { project, health } = p;
  const [activity, files] = await Promise.all([listJobActivity(scope, project.id, 15), listAttachments(scope, { kind: "project", id: project.id })]);
  const L = [`# ${project.name}`, `id: ${project.id}. ${project.kind} project, ${PROJECT_STATUS_LABEL[project.status as ProjectStatus] ?? project.status}.`, ""];
  L.push(`- Progress: ${health.progress}%. Open tasks: ${health.openTasks}${health.overdue ? ` (${health.overdue} overdue)` : ""}. Next due: ${health.nextDue ? formatDay(health.nextDue) : "none"}.`);
  L.push(`- Dates: started ${project.startDate ? formatDay(project.startDate) : "not set"}, deadline ${project.deadline ? formatDay(project.deadline) : "not set"}.`);
  L.push(`- Time: ${formatDuration(health.minutes)} logged${project.estimateHours ? ` of ${project.estimateHours} h estimated` : ""}.`);
  // Members don't see prices (lib/prices.ts).
  if (canSeePrices(scope.role) && (project.price || project.budget || health.revenue || health.spent)) {
    const m = (n: number) => formatMoney(Math.round(n), project.currency);
    L.push(`- Money: ${[project.price && `price ${m(project.price)}`, project.budget && `budget ${m(project.budget)}`, `received ${m(health.revenue + health.clientPaid)}`, `spent ${m(health.spent)}`].filter(Boolean).join(", ")}.`);
  }
  if (p.deals.length) L.push(`- Leads: ${p.deals.map((d) => `${d.title} (${d.id}, ${stageName(d.stage)})`).join(", ")}`);
  if (project.description) L.push("", "## Description", project.description);
  L.push("", "## Stages");
  if (!p.stages.length) L.push("No stages.");
  for (const s of p.stages) {
    const own = stageTasks(p.tasks, s);
    const open = own.filter((t) => !t.done);
    L.push(`### ${s.name} (${s.id})${s.id === project.currentStageId ? " ← current" : s.completedAt ? " ✓" : ""}`);
    for (const t of own.slice(0, 20)) L.push(`- ${t.done ? "[x]" : "[ ]"} ${t.title} (${t.id})${t.dueDate ? `, due ${formatDay(t.dueDate)}` : ""}`);
    if (!own.length) L.push("No tasks.");
    else if (open.length === 0) L.push("All done.");
  }
  const loose = stageTasks(p.tasks, null);
  if (loose.length) {
    L.push("### Not in a stage");
    for (const t of loose.slice(0, 20)) L.push(`- ${t.done ? "[x]" : "[ ]"} ${t.title} (${t.id})${t.dueDate ? `, due ${formatDay(t.dueDate)}` : ""}`);
  }
  if (files.length) L.push("", "## Files", ...files.map(fileLine));
  if (activity.length) {
    L.push("", "## Recent activity");
    for (const a of activity) L.push(`- ${formatDateTime(a.createdAt)}: ${a.body}${a.dealTitle ? ` (${a.dealTitle})` : ""}`);
  }
  return { title: project.name, url: link(projectHref(project.id)), markdown: L.join("\n").slice(0, CHARACTER_LIMIT) };
}

export function registerProjectTools(server: McpServer, ctx: McpContext) {
  const { scope } = ctx;
  const can = (s: string) => ctx.scopes.includes(s as never);

  server.registerTool(
    "alios_list_projects",
    {
      title: "List projects",
      description: `List projects (client jobs, your own products and goals) with status, current stage, progress, open and overdue tasks, and deadline.

Use alios_get_project with an id for stages, tasks per stage and activity.`,
      inputSchema: z.strictObject({
        status: z.enum([...PROJECT_STATUSES, "active"]).default("active").describe("'active' = planning, in progress or maintenance"),
        query: z.string().max(100).optional().describe("Part of the project or client name"),
        response_format: z.enum(["markdown", "json"]).default("markdown"),
      }),
      annotations: READ,
    },
    async ({ status, query, response_format }) => {
      const q = query?.toLowerCase().trim();
      const rows = (await listProjects(scope, todayISO())).filter(
        ({ project, client }) =>
          (status === "active" ? ["planning", "in_progress", "maintenance"].includes(project.status) : project.status === status) &&
          (!q || project.name.toLowerCase().includes(q) || client?.name.toLowerCase().includes(q)),
      );
      const items = rows.slice(0, 50).map(({ project, stage, health, client }) => ({
        id: project.id,
        name: project.name,
        kind: project.kind,
        status: project.status,
        client: client?.name ?? null,
        stage: stage ? { id: stage.id, name: stage.name } : null,
        progress: health.progress,
        open_tasks: health.openTasks,
        overdue_tasks: health.overdue,
        deadline: project.deadline,
      }));
      if (response_format === "json") return json({ total: rows.length, projects: items });
      if (!items.length) return text(`No ${status} projects${q ? ` matching "${q}"` : ""}.`);
      const lines = [`# Projects (${status})`, ""];
      for (const p of items) {
        lines.push(
          `- **${p.name}** (${p.id})${p.client ? ` for ${p.client}` : ""}: ${PROJECT_STATUS_LABEL[p.status as ProjectStatus] ?? p.status}${p.stage ? `, in ${p.stage.name}` : ""}, ${p.progress}%, ${p.open_tasks} open task(s)${p.overdue_tasks ? ` (${p.overdue_tasks} overdue)` : ""}${p.deadline ? `, deadline ${formatDay(p.deadline)}` : ""}`,
        );
      }
      return text(lines.join("\n"));
    },
  );

  server.registerTool(
    "alios_get_project",
    {
      title: "Get a project",
      description: "One project in full: status, progress, time and money, linked leads, each stage with its tasks (ids included), files and recent activity.",
      inputSchema: z.strictObject({ project_id: uuid().describe("Project id from alios_list_projects") }),
      annotations: READ,
    },
    async ({ project_id }) => {
      const found = await projectMarkdown(scope, project_id);
      if (!found) throw new Error(`No project with id ${project_id}. Use alios_list_projects.`);
      return text(found.markdown);
    },
  );

  if (!can("write")) return;

  server.registerTool(
    "alios_move_project_stage",
    {
      title: "Move a project to a stage",
      description: "Move a project to one of its stages (ids from alios_get_project). Earlier stages count as complete; entering a stage the first time adds its checklist as tasks. The project's rules may fire.",
      inputSchema: z.strictObject({ project_id: uuid(), stage_id: uuid() }),
      annotations: EDIT,
    },
    async ({ project_id, stage_id }) => {
      const { project, stage, moved, notice } = await ops.moveProjectStage(scope, project_id, stage_id);
      if (!moved) return text(`${project.name} is already in ${stage.name}.`);
      await auditor(ctx, "alios_move_project_stage").updated("project", project.id, project, `Moved ${project.name} to ${stage.name}`);
      return text(`Moved ${project.name} to ${stage.name}.${notice ? ` Rules: ${notice}` : ""} ${UNDO_HINT}`);
    },
  );

  server.registerTool(
    "alios_set_project_status",
    {
      title: "Set a project's status",
      description: `Change a project's status: ${PROJECT_STATUSES.map((s) => `${s} (${PROJECT_STATUS_LABEL[s]})`).join(", ")}. The project's rules may fire.`,
      inputSchema: z.strictObject({ project_id: uuid(), status: z.enum(PROJECT_STATUSES) }),
      annotations: EDIT,
    },
    async ({ project_id, status }) => {
      const { project, notice } = await ops.setProjectStatus(scope, project_id, status);
      if (project.status === status) return text(`${project.name} is already ${PROJECT_STATUS_LABEL[status]}.`);
      await auditor(ctx, "alios_set_project_status").updated("project", project.id, project, `${project.name}: ${PROJECT_STATUS_LABEL[status]}`);
      return text(`${project.name} is now ${PROJECT_STATUS_LABEL[status]}.${notice ? ` Rules: ${notice}` : ""} ${UNDO_HINT}`);
    },
  );

  server.registerTool(
    "alios_add_project_note",
    {
      title: "Add a note to a project",
      description: "Add a note to a project's activity log, e.g. what a call settled or where the work stands.",
      inputSchema: z.strictObject({ project_id: uuid(), note: z.string().min(1).max(5000) }),
      annotations: ADD,
    },
    async ({ project_id, note }) => {
      const { project, activityId } = await ops.addProjectNote(scope, project_id, note);
      await auditor(ctx, "alios_add_project_note").created("project_note", { id: activityId, projectId: project.id, body: note }, `Note on ${project.name}`);
      return text(`Note added to ${project.name}.`);
    },
  );
}
