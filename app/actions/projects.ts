"use server";

import { canSeePrices, PRICE_FIELDS } from "@/lib/prices";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { asFormState } from "@/lib/ops/errors";
import { getDeal } from "@/lib/data";
import { getProcessTemplate, getProject } from "@/lib/data-projects";
import { enterStage, instantiateProject, logProjectActivity } from "@/lib/project-process";
import { emitProjectEvent, sweepProject } from "@/lib/rules/run";
import { disableRulesForStage, renameRuleStage } from "@/lib/rules/stage-sync";
import * as ops from "@/lib/ops/projects";
import { carryDealWork } from "@/lib/links";
import { adoptDeal } from "@/lib/data-clients";
import { assetsOf } from "@/lib/data-attachments";
import { deleteFiles } from "@/lib/storage";
import { formatMoney, parseAmount } from "@/lib/format";
import { todayISO } from "@/lib/dates";
import { PROJECT_KINDS, PROJECT_STATUSES, REVENUE_KINDS, type ProjectStatus } from "@/lib/projects";
import { CURRENCIES } from "@/lib/stages";
import type { ProjectRevenue } from "@/lib/db/schema";
import type { FormState } from "./auth";

const { projects, projectStages, projectRevenue, tasks, deals } = schema;

const firstError = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";

// Empty form fields become null.
const text = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null));
const day = z
  .string()
  .optional()
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a valid date.")
  .transform((v) => (v ? v : null));
const amount = z
  .string()
  .optional()
  .transform((v) => parseAmount(v))
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0), "Amounts must be positive numbers.");
const hours = z
  .string()
  .optional()
  .transform((v) => (v ? Number(v) : null))
  .refine((v) => v === null || (Number.isInteger(v) && v >= 0 && v < 100_000), "Hours must be a whole number.");
const url = z
  .string()
  .trim()
  .optional()
  .refine((v) => !v || /^https?:\/\//.test(v), "Links must start with http:// or https://")
  .transform((v) => (v ? v : null));

const projectFields = z.object({
  name: z.string().trim().min(1, "Give the project a name.").max(120),
  kind: z.enum(PROJECT_KINDS).default("product"),
  description: text,
  startDate: day,
  deadline: day,
  currency: z.enum(CURRENCIES).default("DZD"),
  budget: amount,
  /** What the client pays for the job. */
  price: amount,
  estimateHours: hours,
  repoUrl: url,
  prodUrl: url,
  stagingUrl: url,
  stack: text,
  hosting: text,
  domain: text,
  domainRenewal: day,
  techNotes: text,
});

async function ownedProject(id: unknown) {
  const { user, scope } = await requireWorkspace();
  const project = typeof id === "string" ? await getProject(scope, id) : undefined;
  if (!project) throw new Error("Project not found");
  return { user, scope, project };
}

export async function createProject(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = projectFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };
  // Members don't set or see prices (lib/prices.ts): a price or limit they send is ignored.
  if (!canSeePrices(scope.role)) for (const k of PRICE_FIELDS) delete (parsed.data as Record<string, unknown>)[k];

  const templateId = String(formData.get("templateId") ?? "") || null;
  if (templateId && !(await getProcessTemplate(scope, templateId))) return { error: "That process no longer exists." };
  const dealId = String(formData.get("dealId") ?? "") || null;
  if (dealId && !(await getDeal(scope, dealId))) return { error: "That lead no longer exists." };

  const made = await asFormState(() => instantiateProject(scope, { ...parsed.data, templateId, startDate: parsed.data.startDate ?? todayISO() }));
  if ("error" in made) return made;
  const project = made.value;
  if (dealId) {
    const d = await db(scope);
    await d.update(deals).set({ projectId: project.id }).where(and(eq(deals.id, dealId), eq(deals.workspaceId, scope.workspaceId)));
    await carryDealWork(scope, dealId, project.id, true);
    await adoptDeal(scope, project.id, dealId);
  }
  redirect(`/projects/${project.id}`);
}

/** Saves the fields sent; the inline edits send one group at a time. */
export async function updateProject(_prev: FormState, formData: FormData): Promise<FormState> {
  const { project, scope } = await ownedProject(formData.get("id"));
  const sent = Object.fromEntries([...formData.keys()].filter((k) => k !== "id").map((k) => [k, formData.get(k)]));
  const parsed = projectFields.partial().safeParse(sent);
  if (!parsed.success) return { error: firstError(parsed.error) };
  // Members don't set or see prices (lib/prices.ts): a price or limit they send is ignored.
  const patch = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => k in sent && (canSeePrices(scope.role) || !(PRICE_FIELDS as readonly string[]).includes(k))));
  if (!Object.keys(patch).length) return { ok: true };
  const d = await db(scope);
  await d.update(projects).set({ ...patch, updatedAt: new Date() }).where(and(eq(projects.id, project.id), eq(projects.workspaceId, scope.workspaceId)));
  // The job owns its deadline and tech details. The deals that sold it carry a copy,
  // so the Plan, Home and renewals keep reading the right dates and links.
  const mirrored = Object.fromEntries(Object.entries(patch).filter(([k]) => MIRRORED_TO_DEALS.includes(k)));
  if (Object.keys(mirrored).length) await d.update(deals).set(mirrored).where(and(eq(deals.projectId, project.id), eq(deals.workspaceId, project.workspaceId)));
  refresh();
  return { ok: true };
}

/** The project's fields its deals keep a copy of. */
const MIRRORED_TO_DEALS = ["deadline", "repoUrl", "prodUrl", "stagingUrl", "stack", "hosting", "domain", "domainRenewal", "techNotes"];

/** A note on the job's activity log, e.g. what a call settled. */
export async function addProjectNote(_prev: FormState, formData: FormData): Promise<FormState> {
  const { project, scope } = await ownedProject(formData.get("projectId"));
  const note = z.string().trim().min(1, "Write the note.").max(5000).safeParse(formData.get("note"));
  if (!note.success) return { error: firstError(note.error) };
  await ops.addProjectNote(scope, project.id, note.data);
  refresh();
  return { ok: true };
}

export async function setProjectStatus(id: string, status: ProjectStatus) {
  const { scope } = await requireWorkspace();
  const res = await asFormState(() => ops.setProjectStatus(scope, id, z.enum(PROJECT_STATUSES).parse(status)));
  if ("error" in res) return { notice: undefined, error: res.error, upgrade: Boolean(res.upgrade) };
  refresh();
  return { notice: res.value.notice, error: undefined, upgrade: false };
}

export async function moveProjectStage(id: string, stageId: string) {
  const { scope } = await requireWorkspace();
  const { notice } = await ops.moveProjectStage(scope, id, z.uuid().parse(stageId));
  refresh();
  return { notice };
}

export async function deleteProject(formData: FormData) {
  const { project, scope } = await ownedProject(formData.get("id"));
  const files = await assetsOf(scope, { kind: "project", id: project.id });
  const d = await db(scope);
  await d.delete(projects).where(and(eq(projects.id, project.id), eq(projects.workspaceId, scope.workspaceId)));
  // Its own files went with it (its leads keep theirs); their objects in the bucket go too.
  await deleteFiles(files).catch(() => {});
  redirect("/projects");
}

// ---- The project's own process ----

const stageName = z.string().trim().min(1, "Name the stage.").max(60);

async function ownedStage(stageId: string) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  const [row] = await d
    .select({ stage: projectStages, project: projects })
    .from(projectStages)
    .innerJoin(projects, eq(projectStages.projectId, projects.id))
    .where(and(eq(projectStages.id, z.uuid().parse(stageId)), eq(projects.workspaceId, scope.workspaceId)));
  if (!row) throw new Error("Stage not found");
  return row;
}

export async function addProjectStage(_prev: FormState, formData: FormData): Promise<FormState> {
  const { project, scope } = await ownedProject(formData.get("projectId"));
  const name = stageName.safeParse(formData.get("name"));
  if (!name.success) return { error: firstError(name.error) };
  const d = await db(scope);
  const existing = await d.select({ position: projectStages.position }).from(projectStages).where(and(eq(projectStages.projectId, project.id), eq(projectStages.workspaceId, scope.workspaceId)));
  const position = existing.reduce((m, s) => Math.max(m, s.position + 1), 0);
  const [stage] = await d.insert(projectStages).values({ workspaceId: scope.workspaceId, projectId: project.id, name: name.data, position }).returning();
  // A project without stages starts in its first one.
  if (!project.currentStageId) await enterStage(project, stage.id, scope.userId);
  refresh();
  return { ok: true };
}

export async function renameProjectStage(stageId: string, name: string) {
  const { scope } = await requireWorkspace();
  const { stage } = await ownedStage(stageId);
  const next = stageName.parse(name);
  const d = await db(scope);
  await d.update(projectStages).set({ name: next }).where(and(eq(projectStages.id, stage.id), eq(projectStages.workspaceId, stage.workspaceId)));
  await renameRuleStage({ projectId: stage.projectId }, stage.name, next);
  refresh();
}

/** Swaps a stage with its neighbour. */
export async function shiftProjectStage(stageId: string, direction: -1 | 1) {
  const { scope } = await requireWorkspace();
  const { stage } = await ownedStage(stageId);
  const d = await db(scope);
  const all = await d.select().from(projectStages).where(and(eq(projectStages.projectId, stage.projectId), eq(projectStages.workspaceId, stage.workspaceId))).orderBy(asc(projectStages.position));
  const i = all.findIndex((s) => s.id === stage.id);
  const other = all[i + direction];
  if (!other) return;
  await d.transaction(async (tx) => {
    await tx.update(projectStages).set({ position: other.position }).where(and(eq(projectStages.id, stage.id), eq(projectStages.workspaceId, stage.workspaceId)));
    await tx.update(projectStages).set({ position: stage.position }).where(and(eq(projectStages.id, other.id), eq(projectStages.workspaceId, other.workspaceId)));
  });
  refresh();
}

/** Deletes a stage. Its tasks stay on the project without a stage. */
export async function deleteProjectStage(stageId: string) {
  const { scope } = await requireWorkspace();
  const { stage, project } = await ownedStage(stageId);
  const d = await db(scope);
  if (project.currentStageId === stage.id) {
    const all = await d.select().from(projectStages).where(and(eq(projectStages.projectId, project.id), eq(projectStages.workspaceId, project.workspaceId))).orderBy(asc(projectStages.position));
    const i = all.findIndex((s) => s.id === stage.id);
    const neighbour = all[i - 1] ?? all[i + 1] ?? null;
    await d.update(projects).set({ currentStageId: neighbour?.id ?? null }).where(and(eq(projects.id, project.id), eq(projects.workspaceId, project.workspaceId)));
  }
  await d.delete(projectStages).where(and(eq(projectStages.id, stage.id), eq(projectStages.workspaceId, stage.workspaceId)));
  await logProjectActivity(project.id, "stage", `Removed the ${stage.name} stage`, scope.userId);
  for (const rule of await disableRulesForStage({ projectId: project.id }, stage.name)) {
    await logProjectActivity(project.id, "rule", `Turned off “${rule}”: it used the ${stage.name} stage`, scope.userId);
  }
  refresh();
}

/** Saves the order of tasks in a stage after a drag. */
export async function reorderStageTasks(projectId: string, stageId: string | null, ids: string[]) {
  const { project, scope } = await ownedProject(projectId);
  const valid = z.array(z.uuid()).max(300).parse(ids);
  const stage = stageId ? z.uuid().parse(stageId) : null;
  const d = await db(scope);
  await d.transaction(async (tx) => {
    for (const [i, id] of valid.entries()) {
      await tx
        .update(tasks)
        .set({ position: i, stageId: stage })
        .where(and(eq(tasks.id, id), eq(tasks.workspaceId, scope.workspaceId), eq(tasks.projectId, project.id)));
    }
  });
  refresh();
}

// ---- Money ----

const revenueFields = z.object({
  amount: z
    .string()
    .transform((v) => parseAmount(v))
    .refine((v): v is number => v !== null && Number.isFinite(v) && v > 0, "Enter the amount received."),
  currency: z.enum(CURRENCIES),
  receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date."),
  kind: z.enum(REVENUE_KINDS).default("one_off"),
  note: text,
});

export async function addRevenue(_prev: FormState, formData: FormData): Promise<FormState> {
  const { project, scope } = await ownedProject(formData.get("projectId"));
  const parsed = revenueFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };
  const d = await db(scope);
  const [row] = await d.insert(projectRevenue).values({ ...parsed.data, workspaceId: scope.workspaceId, ownerId: scope.userId, projectId: project.id }).returning();
  await logProjectActivity(
    project.id,
    "revenue",
    `${parsed.data.kind === "subscription" ? "Subscription income" : "Income"}: ${formatMoney(parsed.data.amount, parsed.data.currency)}`, scope.userId);
  await emitProjectEvent(scope, project.id, { type: "revenue.added", key: `revenue:${row.id}` });
  await sweepProject(scope, project.id);
  refresh();
  return { ok: true };
}

export async function deleteRevenue(id: string) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  const [removed] = await d
    .delete(projectRevenue)
    .where(and(eq(projectRevenue.id, z.uuid().parse(id)), eq(projectRevenue.workspaceId, scope.workspaceId)))
    .returning();
  refresh();
  return removed ?? null;
}

export async function restoreRevenue(snapshot: ProjectRevenue) {
  const { scope } = await requireWorkspace();
  if (!(await getProject(scope, snapshot.projectId))) return;
  const d = await db(scope);
  await d.insert(projectRevenue).values({ ...snapshot, workspaceId: scope.workspaceId, ownerId: scope.userId }).onConflictDoNothing();
  refresh();
}

/** Links or unlinks client deals: their payments and invoices count for the project. */
export async function linkDeal(projectId: string, dealId: string, linked: boolean) {
  const { project, scope } = await ownedProject(projectId);
  const deal = await getDeal(scope, dealId);
  if (!deal) throw new Error("Lead not found");
  const d = await db(scope);
  await d.update(deals).set({ projectId: linked ? project.id : null }).where(and(eq(deals.id, deal.id), eq(deals.workspaceId, scope.workspaceId)));
  await carryDealWork(scope, deal.id, project.id, linked);
  if (linked) await adoptDeal(scope, project.id, deal.id);
  await logProjectActivity(project.id, "note", `${linked ? "Linked" : "Unlinked"} the deal “${deal.title}”`, scope.userId);
  // Its spending and hours now count here (or no longer): the budget and estimate rules may cross a line.
  await sweepProject(scope, project.id);
  refresh();
}
