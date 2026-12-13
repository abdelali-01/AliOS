import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "../../db";
import { getHome } from "../../data";
import { getMoneySnapshot } from "../../data-money";
import { getContentHome } from "../../data-content";
import { listProjects } from "../../data-projects";
import { todayISO, formatDay, formatDateTime, relativeDay } from "../../dates";
import { formatMoney } from "../../format";
import { periodStart } from "../../periods";
import { READ, stageNamer, text, type McpContext } from "../shared";

export function registerOverviewTool(server: McpServer, ctx: McpContext) {
  const { scope } = ctx;

  server.registerTool(
    "alios_get_overview",
    {
      title: "Today's overview",
      description: `What needs attention today in AliOS: follow-ups due, tasks, today's meetings, deadlines this week, active projects, this week's goals, money (received, unpaid, recurring) and content (scheduled, ready to film, streak).

Use this first when the user asks "what should I do today", "brief me", or wants a status summary.`,
      annotations: READ,
    },
    async () => {
      const today = todayISO();
      const stageName = await stageNamer(scope);
      const d = await db(scope);
      const [home, money, content, projects, weekGoals] = await Promise.all([
        getHome(scope, today),
        getMoneySnapshot(scope, today),
        getContentHome(scope, today),
        listProjects(scope, today),
        d
          .select()
          .from(schema.goals)
          .where(and(eq(schema.goals.workspaceId, scope.workspaceId), eq(schema.goals.period, "week"), eq(schema.goals.periodStart, periodStart("week", today))))
          .orderBy(asc(schema.goals.position)),
      ]);
      const m = (n: number) => formatMoney(Math.round(n), money.base);
      const lines = [`# AliOS overview for ${today}`, ""];
      lines.push("## Follow-ups");
      if (!home.followUps.length) lines.push("Nobody is waiting.");
      for (const { deal, reason } of home.followUps) {
        lines.push(`- ${deal.title} (${deal.id}), ${stageName(deal.stage)}:${reason === "due" ? `follow-up ${relativeDay(deal.nextFollowUpAt!, today)}` : reason === "awaiting" ? "waiting on proposal reply" : "no contact for 5+ days"}`);
      }
      lines.push("", "## Today");
      for (const { meeting, dealTitle } of home.todaysMeetings) lines.push(`- Meeting ${formatDateTime(meeting.startsAt)}: ${meeting.title} with ${dealTitle}`);
      for (const { task, dealTitle } of home.openTasks) lines.push(`- Task: ${task.title} (${task.id})${dealTitle ? ` (${dealTitle})` : ""}${task.dueDate ? `, due ${formatDay(task.dueDate)}` : ""}`);
      if (!home.todaysMeetings.length && !home.openTasks.length) lines.push("Nothing due.");
      lines.push("", "## Deadlines this week");
      if (!home.deadlines.length) lines.push("None.");
      for (const x of home.deadlines) lines.push(`- ${x.title}: ${relativeDay(x.deadline!, today)}`);
      const active = projects.filter(({ project }) => ["planning", "in_progress"].includes(project.status));
      lines.push("", "## Active projects");
      if (!active.length) lines.push("None.");
      for (const { project, stage, health } of active.slice(0, 10)) {
        lines.push(`- ${project.name} (${project.id})${stage ? `, in ${stage.name}` : ""}: ${health.progress}%, ${health.openTasks} open task(s)${health.overdue ? `, ${health.overdue} overdue` : ""}`);
      }
      lines.push("", "## This week's goals");
      if (!weekGoals.length) lines.push("None set.");
      for (const g of weekGoals) lines.push(`- ${g.done ? "[x]" : "[ ]"} ${g.title} (${g.id})`);
      lines.push("", "## Money", `- Received this month: ${m(money.receivedThisMonth)}`, `- Waiting to be paid: ${m(money.outstanding)}${money.overdue.length ? ` (${money.overdue.length} overdue)` : ""}`, `- Recurring per month: ${m(money.mrr)}`);
      lines.push("", "## Content", `- Posting streak: ${content.streak} weeks`);
      for (const p of content.upcoming) lines.push(`- Scheduled ${relativeDay(p.scheduledFor!, today)}: ${p.title} (${p.id})`);
      for (const p of content.toFilm) lines.push(`- Ready to film: ${p.title} (${p.id})`);
      return text(lines.join("\n"));
    },
  );
}
