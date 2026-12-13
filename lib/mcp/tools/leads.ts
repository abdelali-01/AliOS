import { canSeePrices, withoutPrices } from "../../prices";
import type { Role } from "../../db/schema";
import "server-only";
import type { TenantScope } from "../../scope";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { and, desc, eq, ilike, or, count as sqlCount } from "drizzle-orm";
import { db, schema } from "../../db";
import { getDealDetails } from "../../data";
import { listDealDocuments } from "../../data-docs";
import { getDealMoney } from "../../data-money";
import { listAttachments } from "../../data-attachments";
import { todayISO, formatDay, formatDateTime, fromLocalInput, relativeDay } from "../../dates";
import { formatBudget, formatMoney } from "../../format";
import { CURRENCIES, PRIORITIES, TRACKS } from "../../stages";
import { dealsIn } from "../../pipeline";
import { dealHref } from "../../routes";
import * as ops from "../../ops/deals";
import { listFollowUps, scheduleFollowUp } from "../../ops/follow-ups";
import { CHANNEL_LABEL, FOLLOW_UP_CHANNELS, FOLLOW_UP_OUTCOMES, OUTCOME_LABEL, type FollowUpChannel, type FollowUpOutcome } from "../../follow-ups";
import { ADD, CHARACTER_LIMIT, EDIT, READ, REMOVE, UNDO_HINT, auditor, fileLine, isoDate, json, link, stageNamer, text, uuid, type McpContext } from "../shared";

/** The full dossier of one lead as Markdown, or null when it isn't the owner's. */
export async function leadMarkdown(scope: TenantScope, leadId: string) {
  const stageName = await stageNamer(scope);
  const today = todayISO();
  const details = await getDealDetails(scope, leadId);
  if (!details) return null;
  // Members don't see prices (lib/prices.ts).
  const deal = withoutPrices(details.deal, scope.role);
  const [money, docs, files, follow] = await Promise.all([
    getDealMoney(scope, deal.id, today),
    listDealDocuments(scope, deal.id),
    listAttachments(scope, { kind: "deal", id: deal.id }),
    listFollowUps(scope, deal.id),
  ]);
  const L: string[] = [`# ${deal.title}`, `id: ${deal.id}${deal.projectId ? `. Project: ${deal.projectId}` : ""}`, ""];
  L.push(`- Stage: ${stageName(deal.stage)}${deal.lostReason ? ` (lost because: ${deal.lostReason})` : ""}`);
  L.push(`- Contact: ${[deal.contactName, deal.company].filter(Boolean).join(", ") || "not set"}${deal.email ? `, ${deal.email}` : ""}${deal.phone ? `, ${deal.phone}` : ""}`);
  L.push(`- Country: ${deal.country ?? "not set"}. Documents in ${deal.language === "en" ? "English" : "French"}.`);
  L.push(`- Type: ${deal.projectType ?? "not set"}. Priority: ${deal.priority}. Source: ${deal.source ?? "unknown"}${deal.sourceDetail ? ` (${deal.sourceDetail})` : ""}`);
  L.push(`- Budget: ${formatBudget(deal.budgetMin, deal.budgetMax, deal.currency) || "not set"}. Deadline: ${deal.deadline ? formatDay(deal.deadline) : "not set"}. Next follow-up: ${deal.nextFollowUpAt ? relativeDay(deal.nextFollowUpAt, today) : "not scheduled"}`);
  if (follow.open.length || follow.done.length) {
    L.push("", "## Follow-ups");
    for (const f of follow.open) L.push(`- Planned ${relativeDay(f.dueOn, today)} by ${CHANNEL_LABEL[f.channel as FollowUpChannel] ?? f.channel}${f.plan ? `: ${f.plan}` : ""} (${f.id})`);
    for (const f of follow.done.slice(0, 6)) {
      L.push(`- Done ${formatDay(f.doneAt!.toISOString().slice(0, 10))} by ${CHANNEL_LABEL[f.channel as FollowUpChannel] ?? f.channel}${f.outcome ? `, ${OUTCOME_LABEL[f.outcome as FollowUpOutcome]}` : ""}${f.feedback ? `: ${f.feedback}` : ""}`);
    }
  }
  if (deal.idea) L.push("", "## Idea", deal.idea);
  if (deal.description) L.push("", "## Requirements", deal.description);
  if (deal.stack || deal.repoUrl || deal.prodUrl) L.push("", "## Tech", [deal.stack && `Stack: ${deal.stack}`, deal.repoUrl && `Repo: ${deal.repoUrl}`, deal.prodUrl && `Live: ${deal.prodUrl}`, deal.hosting && `Hosting: ${deal.hosting}`].filter(Boolean).join("\n"));
  if (details.meetings.length) {
    L.push("", "## Meetings");
    for (const m of details.meetings.slice(0, 8)) {
      L.push(`### ${m.title}, ${formatDateTime(m.startsAt)} (${m.id})`);
      if (m.agenda) L.push(`Agenda: ${m.agenda}`);
      if (m.notes) L.push(`Notes: ${m.notes}`);
    }
  }
  if (details.decisions.length) {
    L.push("", "## Decisions");
    for (const x of details.decisions) L.push(`- ${formatDay(x.decidedOn)}: ${x.summary}${x.why ? ` (why: ${x.why})` : ""} (${x.id})`);
  }
  const open = details.tasks.filter((t) => !t.done);
  if (open.length) {
    L.push("", "## Open tasks");
    for (const t of open) L.push(`- ${t.title} (${t.id})${t.dueDate ? `, due ${formatDay(t.dueDate)}` : ""}`);
  }
  if (money.milestones.length || money.invoices.length) {
    L.push("", "## Money");
    for (const ms of money.milestones) L.push(`- Milestone ${ms.label}: ${formatMoney(ms.amount, deal.currency)}${ms.dueDate ? `, due ${formatDay(ms.dueDate)}` : ""}${ms.invoiceId ? " (invoiced)" : ""}`);
    for (const inv of money.invoices) L.push(`- Invoice ${inv.number}: ${formatMoney(inv.total, inv.currency)}, ${inv.state}, paid ${formatMoney(inv.paid, inv.currency)}`);
  }
  if (docs.length) {
    L.push("", "## Documents");
    for (const doc of docs) L.push(`- ${doc.title} (${doc.id}): ${doc.kind}, ${doc.status}, version ${doc.version}`);
  }
  if (files.length) {
    L.push("", "## Files the client sent or you uploaded");
    for (const f of files) L.push(fileLine(f));
  }
  if (details.activities.length) {
    L.push("", "## Recent activity");
    for (const a of details.activities.slice(0, 12)) L.push(`- ${formatDateTime(a.createdAt)}: ${a.body}`);
  }
  return { title: deal.title, url: link(dealHref(deal.id)), markdown: L.join("\n").slice(0, CHARACTER_LIMIT) };
}

/** "2026-10-24T14:30" is AliOS local time; anything with an offset is taken as is. */
function parseStart(v: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? fromLocalInput(v) : new Date(v);
}

const leadFields = {
  title: z.string().min(1).max(200).optional(),
  contact_name: z.string().max(120).nullable().optional(),
  company: z.string().max(120).nullable().optional(),
  email: z.email().nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  whatsapp: z.string().max(40).nullable().optional(),
  country: z.string().max(60).nullable().optional(),
  language: z.enum(["fr", "en"]).optional().describe("Language for this client's documents"),
  source: z.string().max(60).nullable().optional().describe("Where they came from: Instagram, TikTok, Referral, LinkedIn…"),
  idea: z.string().max(2000).nullable().optional().describe("What they want, in a sentence or two"),
  description: z.string().max(8000).nullable().optional().describe("Requirements; lines starting with '- ' become bullet points in documents"),
  project_type: z.string().max(80).nullable().optional(),
  priority: z.enum(PRIORITIES).optional(),
  budget_min: z.number().nonnegative().nullable().optional(),
  budget_max: z.number().nonnegative().nullable().optional(),
  currency: z.enum(CURRENCIES).optional(),
  deadline: isoDate().nullable().optional(),
  next_follow_up: isoDate().nullable().optional().describe("YYYY-MM-DD, or null to clear"),
};
type LeadArgs = { [K in keyof typeof leadFields]?: z.infer<(typeof leadFields)[K]> };

/** Tool arguments (snake_case) to deal columns, keeping only those sent. */
function toDealPatch(a: LeadArgs, role: Role | undefined): ops.DealPatch {
  // Members don't set or see prices (lib/prices.ts): a budget they send is ignored.
  if (!canSeePrices(role)) a = { ...a, budget_min: undefined, budget_max: undefined };
  const map: Record<string, string> = {
    contact_name: "contactName",
    project_type: "projectType",
    budget_min: "budgetMin",
    budget_max: "budgetMax",
    next_follow_up: "nextFollowUpAt",
  };
  return Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined).map(([k, v]) => [map[k] ?? k, v])) as ops.DealPatch;
}

export function registerLeadTools(server: McpServer, ctx: McpContext) {
  const { scope } = ctx;
  const can = (s: string) => ctx.scopes.includes(s as never);

  server.registerTool(
    "alios_search_leads",
    {
      title: "Search leads",
      description: `Find leads and clients by name, contact, company or email, optionally limited to a group of stages.

Returns one page of leads with ids, stage, contact, budget and next follow-up. A won lead has become a project. Use alios_get_lead with an id for the full dossier.

Examples:
  - "Which leads am I negotiating with?" -> scope="inbound"
  - "Which outbound prospects haven't replied?" -> scope="outbound"
  - "Find Karim's project" -> query="Karim"`,
      inputSchema: z.strictObject({
        query: z.string().max(100).optional().describe("Text to match against title, contact, company or email"),
        scope: z
          .enum(["all", "open", "inbound", "outbound", "won", "closed"])
          .default("all")
          .describe("open = still being worked (inbound and outbound), inbound = in the pipeline, outbound = prospects you reached out to that haven't been moved to the pipeline yet, won = won (each became a project), closed = lost or on hold"),
        limit: z.number().int().min(1).max(50).default(20).describe("Maximum leads to return"),
        offset: z.number().int().min(0).default(0).describe("Leads to skip, for pagination"),
        response_format: z.enum(["markdown", "json"]).default("markdown").describe("'markdown' for reading, 'json' for structured data"),
      }),
      annotations: READ,
    },
    async ({ query, scope: which, limit, offset, response_format }) => {
      const d = await db(scope);
      // The tool's "scope" argument is which leads; the workspace comes from the token.
      const group = which === "closed" ? "side" : which;
      const stageName = await stageNamer(scope);
      const t = query?.trim();
      const where = and(
        eq(schema.deals.workspaceId, scope.workspaceId),
        dealsIn(group),
        t
          ? or(ilike(schema.deals.title, `%${t}%`), ilike(schema.deals.contactName, `%${t}%`), ilike(schema.deals.company, `%${t}%`), ilike(schema.deals.email, `%${t}%`))
          : undefined,
      );
      const [{ total }] = await d.select({ total: sqlCount() }).from(schema.deals).where(and(where, eq(schema.deals.workspaceId, scope.workspaceId)));
      const rows = await d.select().from(schema.deals).where(and(where, eq(schema.deals.workspaceId, scope.workspaceId))).orderBy(desc(schema.deals.updatedAt)).limit(limit).offset(offset);
      const deals = rows.map((r) => ({
        id: r.id,
        title: r.title,
        stage: r.stage,
        contact: r.contactName,
        company: r.company,
        budget: canSeePrices(scope.role) ? formatBudget(r.budgetMin, r.budgetMax, r.currency) || null : null,
        next_follow_up: r.nextFollowUpAt,
        deadline: r.deadline,
        project_id: r.projectId,
      }));
      const nextOffset = offset + deals.length;
      const page = { total, count: deals.length, offset, leads: deals, has_more: total > nextOffset, ...(total > nextOffset ? { next_offset: nextOffset } : {}) };
      if (response_format === "json") return json(page);
      if (!deals.length) return text(t ? `No leads match "${t}" in ${scope}. Try a shorter query or scope="all".` : `No leads in ${scope}.`);
      const lines = [`# Leads (${scope})`, `Showing ${deals.length} of ${total}.`, ""];
      for (const x of deals) {
        lines.push(`- **${x.title}** (${x.id}): ${stageName(x.stage)}${x.contact ? `, ${x.contact}` : ""}${x.company ? ` at ${x.company}` : ""}${x.budget ? `, ${x.budget}` : ""}${x.next_follow_up ? `, follow up ${formatDay(x.next_follow_up)}` : ""}`);
      }
      if (page.has_more) lines.push("", `More: call again with offset=${nextOffset}.`);
      return text(lines.join("\n"));
    },
  );

  server.registerTool(
    "alios_get_lead",
    {
      title: "Get a lead",
      description: `The full dossier of one lead: contact, stage, budget, idea and requirements, meetings with notes, decisions, open tasks, payment milestones and invoices, documents, uploaded files, and recent activity. Meetings, decisions and tasks show their ids.

Read this before writing a proposal, contract, cahier des charges or follow-up message for the client.`,
      inputSchema: z.strictObject({ lead_id: uuid().describe("Lead id from alios_search_leads") }),
      annotations: READ,
    },
    async ({ lead_id }) => {
      const found = await leadMarkdown(scope, lead_id);
      if (!found) throw new Error(`No lead with id ${lead_id}. Use alios_search_leads to find the right id.`);
      return text(found.markdown);
    },
  );

  if (!can("write")) return;

  server.registerTool(
    "alios_create_lead",
    {
      title: "Create a lead",
      description: `Add a new lead to the pipeline, in its first stage. Only the project title is required. For someone you're reaching out to (outbound), set track="outbound": it starts on the outbound board, and alios_move_lead_stage to an inbound stage hands it to the pipeline when they reply.

Example: a message like "Salam, I need an online shop for my bakery, budget around 150k DA" -> title="Bakery online shop", budget_max=150000, currency="DZD", idea=...`,
      inputSchema: z.strictObject({
        ...leadFields,
        title: z.string().min(1).max(200).describe("Short project name, e.g. 'Restaurant website'"),
        track: z.enum(TRACKS).default("inbound").describe("inbound = they came to you; outbound = you're reaching out to them"),
      }),
      annotations: ADD,
    },
    async (a) => {
      const patch = toDealPatch(a, scope.role);
      const deal = await ops.createLead(scope, { ...patch, title: a.title, currency: patch.currency ?? "DZD", language: patch.language ?? "fr", track: a.track }, `${a.track === "outbound" ? "Prospect" : "Lead"} created from ${ctx.clientLabel}`);
      await auditor(ctx, "alios_create_lead").created("lead", deal, `Created lead "${deal.title}"`);
      const where = (await stageNamer(scope))(deal.stage);
      return text(`Created lead "${deal.title}" (${deal.id}). It's ${a.track === "outbound" ? "on the outbound board" : "in the pipeline"} under ${where}.`);
    },
  );

  server.registerTool(
    "alios_update_lead",
    {
      title: "Update a lead",
      description: `Change a lead's details: contact, budget, deadline, priority, requirements, next follow-up… Only the fields you send change; send null to clear one. Contact details also update the client record.

To change the stage use alios_move_lead_stage; to record a contact use alios_log_follow_up.`,
      inputSchema: z.strictObject({ lead_id: uuid(), ...leadFields }),
      annotations: EDIT,
    },
    async ({ lead_id, ...rest }) => {
      const patch = toDealPatch(rest, scope.role);
      if (!Object.keys(patch).length) return text("Nothing to change: send at least one field.");
      const before = await ops.patchLead(scope, lead_id, patch);
      await auditor(ctx, "alios_update_lead").updated("lead", before.id, before, `Updated ${before.title}: ${Object.keys(patch).join(", ")}`);
      return text(`Updated ${before.title}. ${UNDO_HINT}`);
    },
  );

  server.registerTool(
    "alios_move_lead_stage",
    {
      title: "Move a lead to a stage",
      description: `Move a lead along the pipeline. Each workspace names its own stages: the stage of a lead (alios_get_lead, alios_search_leads) shows them. won, on_hold and lost always exist; the open stages before them are often new, qualified, discovery, proposal and negotiation. Outbound stages start with outbound_ (often outbound_researched, outbound_contacted, outbound_followed_up, outbound_replied); moving an outbound prospect to an inbound stage hands it to the pipeline. An unknown stage returns the workspace's list.

Winning a lead (moving it to a client stage) creates its project right away. Losing one takes an optional reason.`,
      inputSchema: z.strictObject({
        lead_id: uuid(),
        stage: z.string().trim().min(1).max(40).describe("A stage key, like won or proposal"),
        lost_reason: z.string().max(300).optional().describe("Why it was lost, when stage is lost"),
      }),
      annotations: EDIT,
    },
    async ({ lead_id, stage, lost_reason }) => {
      const { deal, hint } = await ops.moveStage(scope, lead_id, stage, lost_reason);
      const stageName = await stageNamer(scope);
      if (deal.stage === stage) return text(`${deal.title} is already in ${stageName(stage)}.`);
      await auditor(ctx, "alios_move_lead_stage").updated("lead", deal.id, deal, `Moved ${deal.title}: ${stageName(deal.stage)} → ${stageName(stage)}`);
      const extra = [
        hint?.project?.created && `Its project was created (${hint.project.id}).`,
        hint?.openTasks && `It still has ${hint.openTasks} open task(s).`,
      ].filter(Boolean);
      return text(`Moved ${deal.title} to ${stageName(stage)}. ${extra.join(" ")} ${UNDO_HINT}`.trim());
    },
  );

  server.registerTool(
    "alios_log_follow_up",
    {
      title: "Log a follow-up",
      description:
        "Record that you contacted a lead now (a call, a message): how it went, feedback, and the next follow-up (next_on, or in N days; 0 for none). Closes the planned follow-up that is due, if any.",
      inputSchema: z.strictObject({
        lead_id: uuid(),
        note: z.string().max(2000).default("").describe("Feedback: what they said"),
        outcome: z.enum(FOLLOW_UP_OUTCOMES).optional().describe("How it went"),
        channel: z.enum(FOLLOW_UP_CHANNELS).optional(),
        next_in_days: z.number().int().min(0).max(365).default(3),
        next_on: isoDate().optional().describe("YYYY-MM-DD for the next follow-up; wins over next_in_days"),
      }),
      annotations: ADD,
    },
    async ({ lead_id, note, outcome, channel, next_in_days, next_on }) => {
      const { deal, nextFollowUpAt } = await ops.logFollowUp(scope, lead_id, note, next_in_days, { outcome, channel, nextOn: next_on });
      await auditor(ctx, "alios_log_follow_up").updated("lead", deal.id, deal, `Followed up with ${deal.title}`);
      return text(`Logged the follow-up on ${deal.title}.${nextFollowUpAt ? ` Next one ${relativeDay(nextFollowUpAt, todayISO())}.` : " Nothing else planned."}`);
    },
  );

  server.registerTool(
    "alios_schedule_follow_up",
    {
      title: "Plan a follow-up",
      description: "Plan a follow-up with a lead on a day, by a channel, with what to say. A lead can have several planned; this adds one without replacing the others.",
      inputSchema: z.strictObject({
        lead_id: uuid(),
        due_on: isoDate().describe("YYYY-MM-DD"),
        channel: z.enum(FOLLOW_UP_CHANNELS).default("whatsapp"),
        plan: z.string().max(1000).optional().describe("What to say or ask"),
      }),
      annotations: ADD,
    },
    async ({ lead_id, due_on, channel, plan }) => {
      const { deal, followUp } = await scheduleFollowUp(scope, lead_id, { dueOn: due_on, channel, plan });
      await auditor(ctx, "alios_schedule_follow_up").created("follow_up", followUp, `Follow-up planned with ${deal.title}`);
      return text(`Planned a follow-up with ${deal.title} ${relativeDay(due_on, todayISO())} by ${CHANNEL_LABEL[channel]}.`);
    },
  );

  server.registerTool(
    "alios_add_lead_note",
    {
      title: "Add a note to a lead",
      description: "Add a note to a lead's activity log, e.g. a summary of a call or a message from the client.",
      inputSchema: z.strictObject({ lead_id: uuid(), note: z.string().min(1).max(5000) }),
      annotations: ADD,
    },
    async ({ lead_id, note }) => {
      const { deal, activityId } = await ops.addNote(scope, lead_id, note);
      await auditor(ctx, "alios_add_lead_note").created("lead_note", { id: activityId, dealId: deal.id, body: note }, `Note on ${deal.title}`);
      return text(`Note added to ${deal.title}.`);
    },
  );

  server.registerTool(
    "alios_log_meeting",
    {
      title: "Log or schedule a meeting",
      description: `Schedule a meeting on a lead, or record one that happened with its notes. With meeting_id, edits that meeting instead.

Each action item becomes a task on the lead (on its project's current stage when it has one).
starts_at is "YYYY-MM-DDTHH:MM" in the user's local time, or an ISO time with an offset.`,
      inputSchema: z.strictObject({
        lead_id: uuid(),
        meeting_id: uuid().optional().describe("To edit an existing meeting (ids are in alios_get_lead)"),
        title: z.string().min(1).max(200),
        starts_at: z.string().min(16).max(40),
        duration_min: z.number().int().min(5).max(600).default(30),
        link: z.url({ protocol: /^https?$/ }).nullable().optional(),
        agenda: z.string().max(4000).nullable().optional(),
        notes: z.string().max(10_000).nullable().optional().describe("What was said and settled"),
        action_items: z.array(z.string().min(1).max(300)).max(20).optional().describe("Each becomes a task"),
      }),
      annotations: ADD,
    },
    async ({ lead_id, meeting_id, title, starts_at, duration_min, link: url, agenda, notes, action_items }) => {
      const startsAt = parseStart(starts_at);
      if (Number.isNaN(startsAt.getTime())) throw new Error(`Can't read the time "${starts_at}". Use YYYY-MM-DDTHH:MM.`);
      const res = await ops.saveMeeting(scope, lead_id, { title, startsAt, durationMin: duration_min, link: url ?? null, agenda: agenda ?? null, notes: notes ?? null }, { meetingId: meeting_id, actionItems: action_items });
      const audit = auditor(ctx, "alios_log_meeting");
      if (res.before) await audit.updated("meeting", res.meeting.id, res.before, `Edited the meeting "${title}" on ${res.deal.title}`);
      else await audit.created("meeting", res.meeting, `Meeting "${title}" on ${res.deal.title}`);
      for (const [i, id] of res.taskIds.entries()) await audit.created("task", { id, title: action_items?.[i] ?? "" }, `Task from the meeting: ${action_items?.[i] ?? ""}`);
      return text(`${res.before ? "Saved" : "Added"} the meeting "${title}" (${res.meeting.id}) on ${res.deal.title}, ${formatDateTime(startsAt)}.${res.taskIds.length ? ` ${res.taskIds.length} task(s) added.` : ""}`);
    },
  );

  server.registerTool(
    "alios_add_decision",
    {
      title: "Record a decision",
      description: "Record a decision, on a lead (it shows in its dossier and log) or on its own (it shows in the Plan).",
      inputSchema: z.strictObject({
        lead_id: uuid().optional(),
        summary: z.string().min(1).max(500).describe("What was decided"),
        why: z.string().max(1000).optional(),
        decided_by: z.string().max(120).optional(),
        decided_on: isoDate().optional().describe("Defaults to today"),
      }),
      annotations: ADD,
    },
    async ({ lead_id, summary, why, decided_by, decided_on }) => {
      const decision = await ops.addDecision(scope, lead_id ?? null, { summary, why: why ?? null, decidedBy: decided_by ?? null, decidedOn: decided_on ?? todayISO() });
      await auditor(ctx, "alios_add_decision").created("decision", decision, `Decision: ${summary}`);
      return text(`Recorded the decision (${decision.id}).`);
    },
  );

  if (!can("delete")) return;

  server.registerTool(
    "alios_delete_meeting",
    {
      title: "Delete a meeting",
      description: `Delete a meeting from a lead (and its Google Calendar event). Its tasks stay. ${UNDO_HINT}`,
      inputSchema: z.strictObject({ meeting_id: uuid() }),
      annotations: REMOVE,
    },
    async ({ meeting_id }) => {
      const removed = await ops.deleteMeeting(scope, meeting_id);
      if (!removed) return text("That meeting is already gone.");
      await auditor(ctx, "alios_delete_meeting").deleted("meeting", removed, `Deleted the meeting "${removed.title}"`);
      return text(`Deleted the meeting "${removed.title}". ${UNDO_HINT}`);
    },
  );

  server.registerTool(
    "alios_delete_decision",
    {
      title: "Delete a decision",
      description: `Delete a recorded decision. ${UNDO_HINT}`,
      inputSchema: z.strictObject({ decision_id: uuid() }),
      annotations: REMOVE,
    },
    async ({ decision_id }) => {
      const removed = await ops.deleteDecision(scope, decision_id);
      if (!removed) return text("That decision is already gone.");
      await auditor(ctx, "alios_delete_decision").deleted("decision", removed, `Deleted the decision "${removed.summary}"`);
      return text(`Deleted the decision. ${UNDO_HINT}`);
    },
  );
}
