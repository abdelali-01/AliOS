import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { ensureWorkTypes, getSessions } from "../../data-focus";
import { formatDay, todayISO } from "../../dates";
import { activeMinutes, formatDuration } from "../../duration";
import { getRunningTimer } from "../../data-time";
import { contextLabel } from "../../work-context";
import { periodRange } from "../../periods";
import * as ops from "../../ops/time";
import * as waits from "../../ops/focus-wait";
import { isOpError } from "../../ops/errors";
import { ADD, READ, REMOVE, UNDO_HINT, auditor, isoDate, json, text, uuid, type McpContext } from "../shared";

export function registerTimeTools(server: McpServer, ctx: McpContext) {
  const { scope } = ctx;
  const can = (s: string) => ctx.scopes.includes(s as never);

  server.registerTool(
    "alios_list_time",
    {
      title: "List logged time",
      description: `Time logged between two days (this week by default): totals by work type and by project or lead, and each session with its id. Also lists the work types (ids) for alios_add_time_entry.

Examples:
  - "How many hours did I put into Karim's project this month?" -> from/to = the month, project_id
  - "What did I work on yesterday?" -> from = to = yesterday`,
      inputSchema: z.strictObject({
        from: isoDate().optional(),
        to: isoDate().optional(),
        lead_id: uuid().optional(),
        project_id: uuid().optional(),
        response_format: z.enum(["markdown", "json"]).default("markdown"),
      }),
      annotations: READ,
    },
    async ({ from, to, lead_id, project_id, response_format }) => {
      const week = periodRange("week", todayISO());
      const range = { from: from ?? week.from, to: to ?? (from ? from : week.to) };
      const [all, types] = await Promise.all([getSessions(scope, range.from, range.to, new Date()), ensureWorkTypes(scope)]);
      const sessions = all.filter((s) => (!lead_id || s.dealId === lead_id) && (!project_id || s.projectId === project_id));
      const total = sessions.reduce((n, s) => n + s.minutes, 0);
      const sumBy = (key: (s: (typeof sessions)[number]) => string) => {
        const m = new Map<string, number>();
        for (const s of sessions) m.set(key(s), (m.get(key(s)) ?? 0) + s.minutes);
        return [...m.entries()].sort((a, b) => b[1] - a[1]);
      };
      const typeName = (id: string | null) => types.find((t) => t.id === id)?.name ?? "No type";
      const byType = sumBy((s) => typeName(s.workTypeId));
      const byWork = sumBy((s) => s.projectName ?? s.dealTitle ?? s.pieceTitle ?? "Not linked");
      if (response_format === "json") {
        return json({
          ...range,
          total_minutes: total,
          by_type: Object.fromEntries(byType),
          by_work: Object.fromEntries(byWork),
          sessions: sessions.map((s) => ({ id: s.id, date: s.date, minutes: s.minutes, description: s.description, work_type: typeName(s.workTypeId), project: s.projectName, lead: s.dealTitle, focus_score: s.focusScore })),
          work_types: types.filter((t) => !t.archived).map((t) => ({ id: t.id, name: t.name })),
        });
      }
      const L = [`# Time from ${formatDay(range.from)} to ${formatDay(range.to)}`, `Total: ${formatDuration(total)} in ${sessions.length} session(s).`];
      if (byType.length) L.push("", "## By type", ...byType.map(([k, v]) => `- ${k}: ${formatDuration(v)}`));
      if (byWork.length) L.push("", "## By project or lead", ...byWork.map(([k, v]) => `- ${k}: ${formatDuration(v)}`));
      if (sessions.length) {
        L.push("", "## Sessions");
        for (const s of sessions.slice(-60)) L.push(`- ${formatDay(s.date)}: ${formatDuration(s.minutes)}, ${typeName(s.workTypeId)}${s.description ? `, ${s.description}` : ""}${s.projectName || s.dealTitle ? ` (${s.projectName ?? s.dealTitle})` : ""} (${s.id})`);
      }
      L.push("", "## Work types", ...types.filter((t) => !t.archived).map((t) => `- ${t.name} (${t.id})`));
      return text(L.join("\n"));
    },
  );

  server.registerTool(
    "alios_get_running_session",
    {
      title: "Get the running focus session",
      description: `The session the user is timing right now: what they're working on (intention, task, project or lead), time left in a focus block, and whether they're waiting on you, with any wait cards and their answers. Use it to keep your work on the task they're focused on, and to read their answers to the cards from alios_set_wait_cards.`,
      inputSchema: z.strictObject({}),
      annotations: READ,
    },
    async () => {
      const [r, w] = await Promise.all([getRunningTimer(scope), waits.currentWait(scope)]);
      if (!r) return text("No session is running.");
      const worked = activeMinutes({ ...r, endedAt: null }, Date.now());
      const L = [
        `# ${r.mode === "focus" ? "Focus block" : "Timer"}${r.pausedAt ? " (paused)" : ""}`,
        `- Intention: ${r.description ?? "none set"}`,
        r.taskTitle ? `- Task: ${r.taskTitle}` : null,
        contextLabel(r) ? `- For: ${contextLabel(r)}` : null,
        r.plannedMinutes ? `- ${formatDuration(worked)} of ${formatDuration(r.plannedMinutes)} done` : `- ${formatDuration(worked)} so far`,
      ].filter(Boolean) as string[];
      if (w.wait) {
        L.push("", `## ${w.open ? "Waiting on you" : "Last wait (over)"}`);
        if (!w.wait.cards.length) L.push("No cards.");
        for (const c of w.wait.cards) L.push(`- ${c.kind}: ${c.question}${c.answer ? `\n  Their answer: ${c.answer}` : " (not answered)"}`);
      }
      return text(L.join("\n"));
    },
  );

  if (!can("write")) return;

  server.registerTool(
    "alios_set_wait_cards",
    {
      title: "Leave cards for while they wait",
      description: `While the user waits on you inside a focus block, leave 1 to ${waits.MAX_WAIT_CARDS} short cards that keep their mind on this task. They are shown only when the user asks for them, one at a time, never as a pop-up.

Only call it when a focus block is running (alios_get_running_session, or the context Claude Code's hook adds) and the work will take more than about 2 minutes. Call it once per wait, early; extra cards past ${waits.MAX_WAIT_CARDS} are dropped.

Each card is about what you are doing right now for their task, answerable in one line in under 2 minutes, with no outside material and no trivia:
  - predict: "Which page will the rename break first?"
  - review: "I'm keeping the cache in memory, not Redis. Agree?"
  - plan: "What's the first thing you'll check when I'm done?"
  - recall: "In one line: who is this export for?"
  - read: "Skim lib/ops/time.ts stopRunning(): I'm changing how pauses fold in." (a file or doc of this task only)`,
      inputSchema: z.strictObject({
        cards: z
          .array(
            z.strictObject({
              kind: z.enum(["predict", "review", "plan", "recall", "read"]),
              question: z.string().min(5).max(waits.MAX_QUESTION),
              hint: z.string().max(waits.MAX_HINT).optional().describe("Optional nudge shown under the question"),
            }),
          )
          .min(1)
          .max(waits.MAX_WAIT_CARDS),
      }),
      annotations: ADD,
    },
    async ({ cards }) => {
      try {
        const r = await waits.setWaitCards(scope, cards);
        if (!r.kept) return text(`This wait already has its ${waits.MAX_WAIT_CARDS} cards. That's enough; carry on with the work.`);
        return text(`Left ${r.kept} card(s) for the user${r.dropped ? ` (${r.dropped} dropped: ${waits.MAX_WAIT_CARDS} per wait)` : ""}. Carry on with the work; read their answers with alios_get_running_session before you finish.`);
      } catch (e) {
        if (isOpError(e)) return text(e.message);
        throw e;
      }
    },
  );

  server.registerTool(
    "alios_add_time_entry",
    {
      title: "Log time",
      description: "Log time worked after the fact: a day, how many minutes, what it was, and optionally the lead or project and work type (ids from alios_list_time). Hours on a project count against its estimate and may fire its rules.",
      inputSchema: z.strictObject({
        date: isoDate().optional().describe("Defaults to today"),
        minutes: z.number().int().min(1).max(24 * 60),
        description: z.string().max(300).optional(),
        lead_id: uuid().optional(),
        project_id: uuid().optional(),
        work_type_id: uuid().optional(),
      }),
      annotations: ADD,
    },
    async ({ date, minutes, description, lead_id, project_id, work_type_id }) => {
      const entry = await ops.addTimeEntry(scope, {
        date: date ?? todayISO(),
        minutes,
        description: description ?? null,
        dealId: lead_id ?? null,
        projectId: project_id ?? null,
        workTypeId: work_type_id ?? null,
      });
      await auditor(ctx, "alios_add_time_entry").created("time_entry", entry, `Logged ${formatDuration(minutes)}${description ? `: ${description}` : ""}`);
      return text(`Logged ${formatDuration(minutes)} on ${formatDay(date ?? todayISO())} (${entry.id}).`);
    },
  );

  if (!can("delete")) return;

  server.registerTool(
    "alios_delete_time_entry",
    {
      title: "Delete a time entry",
      description: `Delete a logged session (ids from alios_list_time). ${UNDO_HINT}`,
      inputSchema: z.strictObject({ entry_id: uuid() }),
      annotations: REMOVE,
    },
    async ({ entry_id }) => {
      const removed = await ops.deleteTimeEntry(scope, entry_id);
      if (!removed) return text("That entry is already gone.");
      await auditor(ctx, "alios_delete_time_entry").deleted("time_entry", removed, `Deleted a time entry${removed.description ? `: ${removed.description}` : ""}`);
      return text(`Deleted the time entry. ${UNDO_HINT}`);
    },
  );
}
