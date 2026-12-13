import "server-only";
import type { TenantScope } from "./scope";
import { and, desc, eq, inArray, notExists, sql, or, ilike } from "drizzle-orm";
import { db, schema } from "./db";
import { clientName, jobFromDeal, type ClientDealField } from "./clients";
import { getSettings } from "./data-docs";
import { listProjects } from "./data-projects";
import { convert } from "./money";
import { isClientStage, isOpenStage } from "./stages";
import { LIVE_STATUSES, type ProjectStatus } from "./projects";
import type { Client } from "./db/schema";

const { clients, deals, projects, invoices, payments, activities } = schema;

/** What a lead says about who it's for. */
export type LeadContact = {
  title: string;
  company?: string | null;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  country?: string | null;
  language?: string | null;
  clientAddress?: string | null;
  clientNif?: string | null;
  clientNis?: string | null;
  clientRc?: string | null;
  clientAi?: string | null;
};

type ContactColumn = (typeof DEAL_TO_CLIENT)[keyof typeof DEAL_TO_CLIENT];

/** Each deal field and the client column it's copied from. `company` isn't a column: it's the client's name. */
const DEAL_TO_CLIENT = {
  contactName: "contactName",
  email: "email",
  phone: "phone",
  whatsapp: "whatsapp",
  country: "country",
  language: "language",
  clientAddress: "address",
  clientNif: "nif",
  clientNis: "nis",
  clientRc: "rc",
  clientAi: "ai",
} as const satisfies Partial<Record<ClientDealField, keyof Client>>;

const blank = (v: string | null | undefined) => !v || !v.trim();

/** The company a deal shows for its client: its name, unless that's just the contact's own name. */
export function companyOf(client: Pick<Client, "name" | "contactName">) {
  return client.contactName && client.name.toLowerCase() === client.contactName.trim().toLowerCase() ? null : client.name;
}

export async function getClient(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const d = await db(scope);
  return d.query.clients.findFirst({ where: and(eq(clients.id, id), eq(clients.workspaceId, scope.workspaceId)) });
}

/**
 * The client a lead is for: found by name (company, else contact, else the
 * lead's own name), or created. A client found fills its blanks from the lead.
 */
export async function ensureClient(scope: TenantScope, lead: LeadContact): Promise<Client> {
  const name = clientName(lead);
  const d = await db(scope);
  const find = async () => {
    const [row] = await d
      .select()
      .from(clients)
      .where(and(eq(clients.workspaceId, scope.workspaceId), sql`lower(${clients.name}) = ${name.toLowerCase()}`))
      .limit(1);
    return row;
  };

  const existing = await find();
  if (existing) {
    const patch: Partial<Record<ContactColumn, string>> = {};
    for (const [dealField, column] of Object.entries(DEAL_TO_CLIENT) as [ClientDealField, ContactColumn][]) {
      const incoming = lead[dealField];
      // The language always has a value, so it never counts as blank.
      if (column !== "language" && blank(existing[column]) && !blank(incoming)) patch[column] = incoming!.trim();
    }
    if (!Object.keys(patch).length) return existing;
    const [updated] = await d.update(clients).set({ ...patch, updatedAt: new Date() }).where(and(eq(clients.id, existing.id), eq(clients.workspaceId, scope.workspaceId))).returning();
    return updated;
  }

  const values: typeof clients.$inferInsert = { workspaceId: scope.workspaceId, ownerId: scope.userId, name };
  for (const [dealField, column] of Object.entries(DEAL_TO_CLIENT) as [ClientDealField, ContactColumn][]) {
    const incoming = lead[dealField];
    if (!blank(incoming)) values[column] = incoming!.trim();
  }
  const [created] = await d.insert(clients).values(values).onConflictDoNothing().returning();
  // Lost a race with another save of the same client: it's there now.
  return created ?? (await find())!;
}

/** Copies a client's contact and legal details onto each of its deals, so they all read the same. */
// scoped: deals of a client the caller loaded through the workspace
export async function syncClientToDeals(clientId: string) {
  const d = await db("system");
  const [client] = await d.select().from(clients).where(eq(clients.id, clientId));
  if (!client) return;
  await d
    .update(deals)
    .set({
      company: companyOf(client),
      contactName: client.contactName,
      email: client.email,
      phone: client.phone,
      whatsapp: client.whatsapp,
      country: client.country,
      language: client.language,
      clientAddress: client.address,
      clientNif: client.nif,
      clientNis: client.nis,
      clientRc: client.rc,
      clientAi: client.ai,
    })
    .where(eq(deals.clientId, clientId));
}

/** Puts a deal under its client: the one its details name, created if new. Returns the client. */
export async function assignDealClient(scope: TenantScope, dealId: string, lead: LeadContact) {
  const client = await ensureClient(scope, lead);
  const d = await db(scope);
  await d.update(deals).set({ clientId: client.id }).where(and(eq(deals.id, dealId), eq(deals.workspaceId, scope.workspaceId)));
  await syncClientToDeals(client.id);
  return client;
}

/**
 * A deal's contact or legal details were edited. The same client takes the
 * change (and every deal of it shows it); a different name means a different client.
 */
export async function applyDealEdit(scope: TenantScope, dealId: string, sent: Partial<Record<string, unknown>>) {
  const touched = ["title", "company", ...Object.keys(DEAL_TO_CLIENT)].some((k) => k in sent);
  if (!touched) return;
  const d = await db(scope);
  const [deal] = await d.select().from(deals).where(and(eq(deals.id, dealId), eq(deals.workspaceId, scope.workspaceId)));
  if (!deal) return;
  const client = deal.clientId ? await getClient(scope, deal.clientId) : undefined;
  const name = clientName(deal);

  if (!client || client.name.toLowerCase() !== name.toLowerCase()) {
    const oldClientId = client?.id;
    await assignDealClient(scope, deal.id, deal);
    if (oldClientId) await pruneEmptyClients(scope);
    return;
  }

  const patch: Partial<Record<Exclude<ContactColumn, "language">, string | null>> & { name?: string; language?: string; updatedAt: Date } = {
    updatedAt: new Date(),
  };
  // Same client, maybe typed differently: the new spelling stands.
  if (client.name !== name) patch.name = name;
  for (const [dealField, column] of Object.entries(DEAL_TO_CLIENT) as [ClientDealField, ContactColumn][]) {
    if (!(dealField in sent)) continue;
    if (column === "language") patch.language = deal.language;
    else patch[column] = deal[dealField] ?? null;
  }
  await d.update(clients).set(patch).where(and(eq(clients.id, client.id), eq(clients.workspaceId, scope.workspaceId)));
  await syncClientToDeals(client.id);
}

/** Clients nothing is for any more (and that hold no files), e.g. after a lead was renamed to another client. */
export async function pruneEmptyClients(scope: TenantScope) {
  const d = await db(scope);
  await d.delete(clients).where(
    and(
      eq(clients.workspaceId, scope.workspaceId),
      notExists(d.select({ one: sql`1` }).from(deals).where(eq(deals.clientId, clients.id))),
      notExists(d.select({ one: sql`1` }).from(projects).where(eq(projects.clientId, clients.id))),
      // A client holding files of its own isn't empty.
      notExists(d.select({ one: sql`1` }).from(schema.attachments).where(eq(schema.attachments.clientId, clients.id))),
    ),
  );
}

/**
 * A project takes on the deal that feeds it: it's for that deal's client (when
 * it has none yet), and starts with the job details the deal already had.
 */
export async function adoptDeal(scope: TenantScope, projectId: string, dealId: string) {
  const d = await db(scope);
  const [[deal], [project]] = await Promise.all([
    d.select().from(deals).where(and(eq(deals.id, dealId), eq(deals.workspaceId, scope.workspaceId))),
    d.select().from(projects).where(and(eq(projects.id, projectId), eq(projects.workspaceId, scope.workspaceId))),
  ]);
  if (!deal || !project) return;
  const patch: Partial<typeof projects.$inferInsert> = jobFromDeal(project, deal);
  if (!project.clientId && deal.clientId) patch.clientId = deal.clientId;
  if (!Object.keys(patch).length) return;
  await d.update(projects).set({ ...patch, updatedAt: new Date() }).where(and(eq(projects.id, project.id), eq(projects.workspaceId, scope.workspaceId)));
}

// ---- Reading clients ----

type Rates = Parameters<typeof convert>[3];

/** What one deal has been billed, in its own currency. */
type DealMoney = { invoiced: number; received: number; waiting: number; overdue: number };

/** Billing per deal: invoiced, received, still waiting on sent invoices, and how many of those are late. */
async function moneyByDeal(scope: TenantScope, dealIds: string[], today: string) {
  const byDeal = new Map<string, DealMoney & { currency: string }>();
  if (!dealIds.length) return byDeal;
  const d = await db(scope);
  const [invs, pays] = await Promise.all([
    d
      .select({ id: invoices.id, dealId: invoices.dealId, total: invoices.total, currency: invoices.currency, status: invoices.status, dueDate: invoices.dueDate })
      .from(invoices)
      .where(and(eq(invoices.workspaceId, scope.workspaceId), inArray(invoices.dealId, dealIds))),
    d
      .select({ dealId: payments.dealId, invoiceId: payments.invoiceId, amount: payments.amount, currency: payments.currency })
      .from(payments)
      .where(and(eq(payments.workspaceId, scope.workspaceId), inArray(payments.dealId, dealIds))),
  ]);
  const paidOn = new Map<string, number>();
  for (const p of pays) if (p.invoiceId) paidOn.set(p.invoiceId, (paidOn.get(p.invoiceId) ?? 0) + p.amount);
  const row = (dealId: string, currency: string) => {
    const r = byDeal.get(dealId) ?? { invoiced: 0, received: 0, waiting: 0, overdue: 0, currency };
    byDeal.set(dealId, r);
    return r;
  };
  for (const i of invs) {
    if (i.status === "void") continue;
    const r = row(i.dealId, i.currency);
    r.invoiced += i.total;
    const left = Math.max(i.total - (paidOn.get(i.id) ?? 0), 0);
    if (i.status !== "draft" && left > 0.005) {
      r.waiting += left;
      if (i.dueDate && i.dueDate < today) r.overdue += 1;
    }
  }
  for (const p of pays) row(p.dealId, p.currency).received += p.amount;
  return byDeal;
}

const inBase = (amount: number, from: string, base: string, rates: Rates) => convert(amount, from, base, rates);

export type ClientSummary = {
  client: Client;
  /** Has won work (a client-stage deal or a project) rather than only leads. */
  isClient: boolean;
  jobs: number;
  liveJobs: number;
  leads: number;
  /** In the base currency. */
  received: number;
  waiting: number;
  overdue: number;
  invoiced: number;
  nextDeadline: string | null;
  lastContact: Date | null;
};

const isWonStage = isClientStage;
const isLeadStage = isOpenStage;

/** Every client with what it's worth knowing at a glance: jobs, leads, money, what's next. */
export async function listClientSummaries(scope: TenantScope, today: string): Promise<{ rows: ClientSummary[]; base: string }> {
  const d = await db(scope);
  const [all, dealRows, projectRows, profile] = await Promise.all([
    d.select().from(clients).where(eq(clients.workspaceId, scope.workspaceId)).orderBy(clients.name),
    d.select().from(deals).where(eq(deals.workspaceId, scope.workspaceId)),
    d.select({ id: projects.id, clientId: projects.clientId, status: projects.status, deadline: projects.deadline }).from(projects).where(eq(projects.workspaceId, scope.workspaceId)),
    getSettings(scope),
  ]);
  const money = await moneyByDeal(scope, dealRows.map((x) => x.id), today);
  const base = profile.baseCurrency;

  const rows = all.map((client): ClientSummary => {
    const its = dealRows.filter((x) => x.clientId === client.id);
    const jobsOf = projectRows.filter((p) => p.clientId === client.id);
    // A won deal with no project yet is still a job: it just hasn't been set up.
    const unsetJobs = its.filter((x) => isWonStage(x.stage) && !x.projectId);
    const live = jobsOf.filter((p) => LIVE_STATUSES.includes(p.status as ProjectStatus));
    const deadlines = [
      ...live.map((p) => p.deadline),
      ...unsetJobs.filter((x) => isWonStage(x.stage)).map((x) => x.deadline),
    ].filter((v): v is string => !!v);
    const totals = { received: 0, waiting: 0, overdue: 0, invoiced: 0 };
    for (const x of its) {
      const m = money.get(x.id);
      if (!m) continue;
      totals.received += inBase(m.received, m.currency, base, profile.rates);
      totals.waiting += inBase(m.waiting, m.currency, base, profile.rates);
      totals.invoiced += inBase(m.invoiced, m.currency, base, profile.rates);
      totals.overdue += m.overdue;
    }
    const contacts = its.map((x) => x.lastContactAt).filter((v): v is Date => !!v);
    return {
      client,
      isClient: jobsOf.length > 0 || its.some((x) => isWonStage(x.stage)),
      jobs: jobsOf.length + unsetJobs.length,
      liveJobs: live.length + unsetJobs.filter((x) => isWonStage(x.stage)).length,
      leads: its.filter((x) => isLeadStage(x.stage)).length,
      ...totals,
      nextDeadline: deadlines.sort()[0] ?? null,
      lastContact: contacts.length ? new Date(Math.max(...contacts.map((c) => c.getTime()))) : null,
    };
  });
  return { rows, base };
}

/** One client in full: its projects, leads, billing per project, and recent activity. */
export async function getClientOverview(scope: TenantScope, id: string, today: string) {
  const client = await getClient(scope, id);
  if (!client) return null;
  const d = await db(scope);
  const [its, allProjects, profile] = await Promise.all([
    d.select().from(deals).where(and(eq(deals.workspaceId, scope.workspaceId), eq(deals.clientId, client.id))).orderBy(desc(deals.updatedAt)),
    listProjects(scope, today),
    getSettings(scope),
  ]);
  const jobs = allProjects.filter((r) => r.project.clientId === client.id);
  const dealIds = its.map((x) => x.id);
  const money = await moneyByDeal(scope, dealIds, today);
  const activity = dealIds.length
    ? await d
        .select({ id: activities.id, body: activities.body, kind: activities.kind, createdAt: activities.createdAt, dealId: deals.id, dealTitle: deals.title, projectId: deals.projectId, actorName: schema.users.name })
        .from(activities)
        .innerJoin(deals, eq(activities.dealId, deals.id))
        .leftJoin(schema.users, eq(schema.users.id, activities.actorId))
        .where(and(inArray(activities.dealId, dealIds), eq(activities.workspaceId, scope.workspaceId)))
        .orderBy(desc(activities.createdAt))
        .limit(8)
    : [];

  const base = profile.baseCurrency;
  const projectName = new Map(jobs.map((j) => [j.project.id, j.project.name]));
  const billing = its.flatMap((x) => {
    const m = money.get(x.id);
    return m ? [{ deal: x, title: (x.projectId && projectName.get(x.projectId)) || x.title, money: m }] : [];
  });
  const totals = { invoiced: 0, received: 0, waiting: 0, overdue: 0 };
  for (const r of billing) {
    totals.invoiced += inBase(r.money.invoiced, r.money.currency, base, profile.rates);
    totals.received += inBase(r.money.received, r.money.currency, base, profile.rates);
    totals.waiting += inBase(r.money.waiting, r.money.currency, base, profile.rates);
    totals.overdue += r.money.overdue;
  }
  return {
    client,
    base,
    jobs,
    /** Won deals whose job hasn't been set up as a project yet. */
    unsetJobs: its.filter((x) => isWonStage(x.stage) && !x.projectId),
    leads: its.filter((x) => isLeadStage(x.stage)),
    parked: its.filter((x) => x.stage === "on_hold" || x.stage === "lost"),
    billing,
    totals,
    activity,
  };
}

/** Clients by name, contact or email, for the command palette. Empty query: the latest few. */
export async function searchClients(scope: TenantScope, q: string) {
  const d = await db(scope);
  const term = q.trim();
  // Typed % and _ match themselves, not "anything".
  const like = `%${term.replace(/[%_\\]/g, (c) => "\\" + c)}%`;
  return d
    .select({ id: clients.id, name: clients.name, contactName: clients.contactName })
    .from(clients)
    .where(
      and(
        eq(clients.workspaceId, scope.workspaceId),
        term ? or(ilike(clients.name, like), ilike(clients.contactName, like), ilike(clients.email, like)) : undefined,
      ),
    )
    .orderBy(desc(clients.createdAt))
    .limit(term ? 8 : 3);
}
