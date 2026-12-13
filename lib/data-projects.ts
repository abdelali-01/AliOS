import "server-only";
import type { TenantScope } from "./scope";
import { and, asc, count, desc, eq, ilike, inArray, lt, lte, or, sql, getTableColumns } from "drizzle-orm";
import { db, schema } from "./db";
import { getSettings } from "./data-docs";
import { activeMinutes } from "./duration";
import { convert } from "./money";
import { DEFAULT_PROCESSES } from "./default-processes";
import { CAN_BE_LATE, LIVE_STATUSES, monthlyRecurring, projectProgress } from "./projects";
import type { Project, ProjectStage, Task } from "./db/schema";

const {
  projects,
  projectStages,
  projectRevenue,
  projectActivity,
  processTemplates,
  templateStages,
  templateStageTasks,
  projectRules,
  tasks,
  expenses,
  timeEntries,
  deals,
  invoices,
  payments,
  settings,
} = schema;

const UUID = /^[0-9a-f-]{36}$/i;

// ---- Process templates ----

/** Gives a new account the starter processes, once. */
export async function ensureProcesses(scope: TenantScope) {
  const s = await getSettings(scope);
  if (s.processesSeeded) return;
  const d = await db(scope);
  await d.transaction(async (tx) => {
    await tx
      .insert(settings)
      .values({ workspaceId: scope.workspaceId, processesSeeded: true })
      .onConflictDoUpdate({ target: settings.workspaceId, set: { processesSeeded: true } });
    for (const [i, p] of DEFAULT_PROCESSES.entries()) {
      const [tpl] = await tx
        .insert(processTemplates)
        .values({ workspaceId: scope.workspaceId, ownerId: scope.userId, name: p.name, kind: p.kind, description: p.description, position: i })
        .returning();
      for (const [j, st] of p.stages.entries()) {
        const [stage] = await tx.insert(templateStages).values({ workspaceId: scope.workspaceId, templateId: tpl.id, name: st.name, position: j }).returning();
        if (st.tasks.length) {
          await tx.insert(templateStageTasks).values(
            st.tasks.map((t, k) => ({
              workspaceId: scope.workspaceId,
              stageId: stage.id,
              title: t.title,
              priority: t.priority ?? "medium",
              dueOffsetDays: t.dueOffsetDays ?? null,
              position: k,
            })),
          );
        }
      }
      if (p.rules?.length) {
        await tx.insert(projectRules).values(
          p.rules.map((r, k) => ({ workspaceId: scope.workspaceId, ownerId: scope.userId, templateId: tpl.id, name: r.name, trigger: r.trigger, conditions: r.conditions ?? {}, actions: r.actions, position: k })),
        );
      }
    }
  });
}

export type TemplateWithStages = Awaited<ReturnType<typeof listProcessTemplates>>[number];

export async function listProcessTemplates(scope: TenantScope) {
  await ensureProcesses(scope);
  const d = await db(scope);
  const tpls = await d
    .select()
    .from(processTemplates)
    .where(eq(processTemplates.workspaceId, scope.workspaceId))
    .orderBy(asc(processTemplates.position), asc(processTemplates.createdAt));
  if (!tpls.length) return [];
  const stages = await d
    .select()
    .from(templateStages)
    .where(and(inArray(templateStages.templateId, tpls.map((t) => t.id)), eq(templateStages.workspaceId, scope.workspaceId)))
    .orderBy(asc(templateStages.position));
  const items = stages.length
    ? await d
        .select()
        .from(templateStageTasks)
        .where(and(inArray(templateStageTasks.stageId, stages.map((s) => s.id)), eq(templateStageTasks.workspaceId, scope.workspaceId)))
        .orderBy(asc(templateStageTasks.position))
    : [];
  const rules = await d
    .select()
    .from(projectRules)
    .where(and(inArray(projectRules.templateId, tpls.map((t) => t.id)), eq(projectRules.workspaceId, scope.workspaceId)))
    .orderBy(asc(projectRules.position), asc(projectRules.createdAt));
  return tpls.map((t) => ({
    ...t,
    rules: rules.filter((r) => r.templateId === t.id),
    stages: stages
      .filter((s) => s.templateId === t.id)
      .map((s) => ({ ...s, tasks: items.filter((i) => i.stageId === s.id) })),
  }));
}

/** What the new-project form needs: the processes to pick from and the base currency. */
export async function projectSetup(scope: TenantScope) {
  const [templates, profile] = await Promise.all([listProcessTemplates(scope), getSettings(scope)]);
  return {
    templates: templates.map((t) => ({ id: t.id, name: t.name, kind: t.kind, description: t.description, stages: t.stages.map((s) => s.name) })),
    currency: profile.baseCurrency,
  };
}

export async function getProcessTemplate(scope: TenantScope, id: string) {
  if (!UUID.test(id)) return undefined;
  const all = await listProcessTemplates(scope);
  return all.find((t) => t.id === id);
}

// ---- Projects ----

export async function getProject(scope: TenantScope, id: string) {
  if (!UUID.test(id)) return undefined;
  const d = await db(scope);
  return d.query.projects.findFirst({ where: and(eq(projects.id, id), eq(projects.workspaceId, scope.workspaceId)) });
}

export async function projectOptions(scope: TenantScope) {
  const d = await db(scope);
  return d
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(and(eq(projects.workspaceId, scope.workspaceId), inArray(projects.status, [...LIVE_STATUSES])))
    .orderBy(asc(projects.name));
}

export type ProjectHealth = {
  progress: number;
  openTasks: number;
  doneTasks: number;
  overdue: number;
  nextDue: string | null;
  spent: number;
  revenue: number;
  mrr: number;
  /** Paid on linked client deals, in the project's currency. */
  clientPaid: number;
  minutes: number;
};

type Money = { amount: number; currency: string };

/** Everything the health numbers need, for many projects in a few queries. */
async function loadMetrics(scope: TenantScope, ids: string[], now: Date) {
  const d = await db(scope);
  if (!ids.length) {
    return { stages: [], tasks: [], spend: [], revenue: [], time: [], paid: [], rates: (await getSettings(scope)).rates };
  }
  const [stageRows, taskRows, spendRows, revenueRows, timeRows, paidRows, profile] = await Promise.all([
    d.select().from(projectStages).where(inArray(projectStages.projectId, ids)).orderBy(asc(projectStages.position)),
    d
      .select({ projectId: tasks.projectId, stageId: tasks.stageId, done: tasks.done, dueDate: tasks.dueDate })
      .from(tasks)
      .where(and(eq(tasks.workspaceId, scope.workspaceId), inArray(tasks.projectId, ids))),
    d
      .select({ projectId: expenses.projectId, amount: expenses.amount, currency: expenses.currency })
      .from(expenses)
      .where(and(eq(expenses.workspaceId, scope.workspaceId), inArray(expenses.projectId, ids))),
    d
      .select({ projectId: projectRevenue.projectId, amount: projectRevenue.amount, currency: projectRevenue.currency, kind: projectRevenue.kind, receivedOn: projectRevenue.receivedOn })
      .from(projectRevenue)
      .where(and(eq(projectRevenue.workspaceId, scope.workspaceId), inArray(projectRevenue.projectId, ids))),
    d
      .select({ projectId: timeEntries.projectId, startedAt: timeEntries.startedAt, endedAt: timeEntries.endedAt, pausedMs: timeEntries.pausedMs, pausedAt: timeEntries.pausedAt })
      .from(timeEntries)
      .where(and(eq(timeEntries.workspaceId, scope.workspaceId), inArray(timeEntries.projectId, ids))),
    d
      .select({ projectId: deals.projectId, amount: payments.amount, currency: payments.currency })
      .from(payments)
      .innerJoin(deals, eq(payments.dealId, deals.id))
      .where(and(eq(payments.workspaceId, scope.workspaceId), inArray(deals.projectId, ids))),
    getSettings(scope),
  ]);
  return {
    stages: stageRows,
    tasks: taskRows,
    spend: spendRows,
    revenue: revenueRows,
    time: timeRows.map((t) => ({ projectId: t.projectId, minutes: activeMinutes(t, now.getTime()) })),
    paid: paidRows,
    rates: profile.rates,
  };
}

function healthOf(p: Project, m: Awaited<ReturnType<typeof loadMetrics>>, today: string): ProjectHealth {
  const sum = (rows: (Money & { projectId: string | null })[]) =>
    rows.filter((r) => r.projectId === p.id).reduce((s, r) => s + convert(r.amount, r.currency, p.currency, m.rates), 0);
  const own = m.tasks.filter((t) => t.projectId === p.id);
  const open = own.filter((t) => !t.done);
  const dues = open.map((t) => t.dueDate).filter((v): v is string => !!v).sort();
  const revenueRows = m.revenue
    .filter((r) => r.projectId === p.id)
    .map((r) => ({ ...r, amount: convert(r.amount, r.currency, p.currency, m.rates) }));
  return {
    progress: p.status === "done" ? 100 : projectProgress(m.stages.filter((s) => s.projectId === p.id), own, p.currentStageId),
    openTasks: open.length,
    doneTasks: own.length - open.length,
    // Delivered or archived work has nothing left to be late on.
    overdue: (LIVE_STATUSES as readonly string[]).includes(p.status) ? dues.filter((v) => v < today).length : 0,
    nextDue: dues.find((v) => v >= today) ?? null,
    spent: sum(m.spend),
    revenue: revenueRows.reduce((s, r) => s + r.amount, 0),
    mrr: monthlyRecurring(revenueRows, today),
    clientPaid: sum(m.paid),
    minutes: m.time.filter((t) => t.projectId === p.id).reduce((s, t) => s + t.minutes, 0),
  };
}

export async function getProjectHealth(scope: TenantScope, project: Project, today: string, now = new Date()) {
  return healthOf(project, await loadMetrics(scope, [project.id], now), today);
}

export type ProjectRow = Awaited<ReturnType<typeof listProjects>>[number];

export async function listProjects(scope: TenantScope, today: string, now = new Date()) {
  const d = await db(scope);
  const rows = await d
    .select()
    .from(projects)
    .where(eq(projects.workspaceId, scope.workspaceId))
    .orderBy(asc(projects.position), desc(projects.updatedAt));
  const ids = rows.map((r) => r.id);
  const [m, linked, owners] = await Promise.all([
    loadMetrics(scope, ids, now),
    ids.length
      ? d.select({ id: deals.id, title: deals.title, projectId: deals.projectId }).from(deals).where(and(eq(deals.workspaceId, scope.workspaceId), inArray(deals.projectId, ids)))
      : Promise.resolve([]),
    d.select({ id: schema.clients.id, name: schema.clients.name }).from(schema.clients).where(eq(schema.clients.workspaceId, scope.workspaceId)),
  ]);
  return rows.map((project) => {
    const stages = m.stages.filter((s) => s.projectId === project.id);
    return {
      project,
      stages,
      stage: stages.find((s) => s.id === project.currentStageId) ?? null,
      health: healthOf(project, m, today),
      deals: linked.filter((l) => l.projectId === project.id),
      /** Who the job is for. Null for your own products and goals. */
      client: owners.find((c) => c.id === project.clientId) ?? null,
    };
  });
}

export async function getProjectDetails(scope: TenantScope, id: string, today: string, now = new Date()) {
  const project = await getProject(scope, id);
  if (!project) return null;
  const d = await db(scope);
  const [m, taskRows, revenue, spend, time, activity, linked, rules] = await Promise.all([
    loadMetrics(scope, [project.id], now),
    d
      .select()
      .from(tasks)
      .where(and(eq(tasks.workspaceId, scope.workspaceId), eq(tasks.projectId, project.id)))
      .orderBy(asc(tasks.done), asc(tasks.position), asc(tasks.createdAt)),
    d.select().from(projectRevenue).where(eq(projectRevenue.projectId, project.id)).orderBy(desc(projectRevenue.receivedOn)),
    d
      .select()
      .from(expenses)
      .where(and(eq(expenses.workspaceId, scope.workspaceId), eq(expenses.projectId, project.id)))
      .orderBy(desc(expenses.spentOn)),
    d
      .select()
      .from(timeEntries)
      .where(and(eq(timeEntries.workspaceId, scope.workspaceId), eq(timeEntries.projectId, project.id)))
      .orderBy(desc(timeEntries.startedAt))
      .limit(50),
    d
      .select({ ...getTableColumns(projectActivity), actorName: schema.users.name })
      .from(projectActivity)
      .leftJoin(schema.users, eq(schema.users.id, projectActivity.actorId))
      .where(and(eq(projectActivity.projectId, project.id), eq(projectActivity.workspaceId, scope.workspaceId)))
      .orderBy(desc(projectActivity.createdAt))
      .limit(30),
    d
      .select({ id: deals.id, title: deals.title, stage: deals.stage })
      .from(deals)
      .where(and(eq(deals.workspaceId, scope.workspaceId), eq(deals.projectId, project.id))),
    d
      .select()
      .from(projectRules)
      .where(eq(projectRules.projectId, project.id))
      .orderBy(asc(projectRules.position), asc(projectRules.createdAt)),
  ]);
  const linkedInvoices = linked.length
    ? await d
        .select({
          id: invoices.id,
          number: invoices.number,
          total: invoices.total,
          currency: invoices.currency,
          status: invoices.status,
          dueDate: invoices.dueDate,
          dealId: invoices.dealId,
          paid: sql<number>`coalesce((select sum(${payments.amount}) from ${payments} where ${payments.invoiceId} = ${invoices.id}), 0)`.mapWith(Number),
        })
        .from(invoices)
        .where(and(inArray(invoices.dealId, linked.map((l) => l.id)), eq(invoices.workspaceId, scope.workspaceId)))
        .orderBy(desc(invoices.issueDate))
    : [];
  const stages = m.stages;
  return {
    project,
    stages,
    stage: stages.find((s) => s.id === project.currentStageId) ?? null,
    tasks: taskRows,
    revenue,
    expenses: spend,
    time: time.map((t) => ({ ...t, minutes: activeMinutes(t, now.getTime()) })),
    activity,
    deals: linked,
    rules,
    invoices: linkedInvoices,
    health: healthOf(project, m, today),
  };
}

export type ProjectDetails = NonNullable<Awaited<ReturnType<typeof getProjectDetails>>>;

/** Tasks of a stage, in order. */
export function stageTasks(all: Task[], stage: ProjectStage | null) {
  return all.filter((t) => (stage ? t.stageId === stage.id : !t.stageId));
}

/** Open project tasks past their due date, for the sidebar badge. */
export async function countOverdueProjectTasks(scope: TenantScope, today: string) {
  const d = await db(scope);
  const [row] = await d
    .select({ n: count() })
    .from(tasks)
    .innerJoin(projects, eq(tasks.projectId, projects.id))
    .where(
      and(
        eq(tasks.workspaceId, scope.workspaceId),
        eq(tasks.done, false),
        lt(tasks.dueDate, today),
        inArray(projects.status, [...LIVE_STATUSES]),
      ),
    );
  return row.n;
}

/** Undelivered projects due by `soon` (or already late), for Home. Maintenance and delivered work have no deadline left to meet. */
export async function projectsDueBy(scope: TenantScope, soon: string) {
  const d = await db(scope);
  return d
    .select({ id: projects.id, name: projects.name, deadline: projects.deadline })
    .from(projects)
    .where(
      and(
        eq(projects.workspaceId, scope.workspaceId),
        inArray(projects.status, [...CAN_BE_LATE]),
        lte(projects.deadline, soon),
      ),
    )
    .orderBy(asc(projects.deadline));
}

export async function searchProjects(scope: TenantScope, q: string) {
  const d = await db(scope);
  const term = q.trim();
  return d
    .select({ id: projects.id, name: projects.name, status: projects.status, clientName: schema.clients.name })
    .from(projects)
    .leftJoin(schema.clients, eq(projects.clientId, schema.clients.id))
    .where(and(eq(projects.workspaceId, scope.workspaceId), term ? or(ilike(projects.name, `%${term}%`), ilike(schema.clients.name, `%${term}%`)) : undefined))
    .orderBy(desc(projects.updatedAt))
    .limit(term ? 6 : 3);
}

export type JobActivityItem = { id: string; kind: string; body: string; createdAt: Date; dealTitle: string | null; actorName: string | null };

/** The job's story: its own log and its deals' (calls, stage moves, payments), newest first. */
export async function listJobActivity(scope: TenantScope, projectId: string, limit = 60): Promise<JobActivityItem[]> {
  const d = await db(scope);
  const [own, fromDeals] = await Promise.all([
    d
      .select({ ...getTableColumns(projectActivity), actorName: schema.users.name })
      .from(projectActivity)
      .leftJoin(schema.users, eq(schema.users.id, projectActivity.actorId))
      .where(and(eq(projectActivity.projectId, projectId), eq(projectActivity.workspaceId, scope.workspaceId)))
      .orderBy(desc(projectActivity.createdAt))
      .limit(limit),
    d
      .select({ id: schema.activities.id, kind: schema.activities.kind, body: schema.activities.body, createdAt: schema.activities.createdAt, dealTitle: deals.title, actorName: schema.users.name })
      .from(schema.activities)
      .innerJoin(deals, eq(schema.activities.dealId, deals.id))
      .leftJoin(schema.users, eq(schema.users.id, schema.activities.actorId))
      .where(and(eq(deals.workspaceId, scope.workspaceId), eq(deals.projectId, projectId)))
      .orderBy(desc(schema.activities.createdAt))
      .limit(limit),
  ]);
  return [...own.map((a) => ({ id: a.id, kind: a.kind, body: a.body, createdAt: a.createdAt, dealTitle: null, actorName: a.actorName })), ...fromDeals]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, limit);
}
