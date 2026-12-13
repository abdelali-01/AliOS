"use server";

import { refresh } from "next/cache";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { managerOrError, requireManager } from "@/lib/manager";
import { PROJECT_KINDS } from "@/lib/projects";
import { disableRulesForStage, renameRuleStage } from "@/lib/rules/stage-sync";
import { PRIORITIES } from "@/lib/stages";
import type { FormState } from "./auth";

const { processTemplates, templateStages, templateStageTasks } = schema;

const firstError = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";

const templateFields = z.object({
  name: z.string().trim().min(1, "Name the process.").max(80),
  kind: z.enum(PROJECT_KINDS).default("other"),
  description: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform((v) => (v ? v : null)),
});

async function ownedTemplate(id: unknown) {
  const { user, scope } = await requireManager();
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) throw new Error("Process not found");
  const d = await db(scope);
  const [tpl] = await d
    .select()
    .from(processTemplates)
    .where(and(eq(processTemplates.id, parsed.data), eq(processTemplates.workspaceId, scope.workspaceId)));
  if (!tpl) throw new Error("Process not found");
  return { user, tpl };
}

async function ownedTemplateStage(id: string) {
  const { scope } = await requireManager();
  const d = await db(scope);
  const [row] = await d
    .select({ stage: templateStages })
    .from(templateStages)
    .innerJoin(processTemplates, eq(templateStages.templateId, processTemplates.id))
    .where(and(eq(templateStages.id, z.uuid().parse(id)), eq(processTemplates.workspaceId, scope.workspaceId)));
  if (!row) throw new Error("Stage not found");
  return row.stage;
}

async function ownedTemplateTask(id: string) {
  const { scope } = await requireManager();
  const d = await db(scope);
  const [row] = await d
    .select({ task: templateStageTasks })
    .from(templateStageTasks)
    .innerJoin(templateStages, eq(templateStageTasks.stageId, templateStages.id))
    .innerJoin(processTemplates, eq(templateStages.templateId, processTemplates.id))
    .where(and(eq(templateStageTasks.id, z.uuid().parse(id)), eq(processTemplates.workspaceId, scope.workspaceId)));
  if (!row) throw new Error("Checklist item not found");
  return row.task;
}

export async function createProcessTemplate(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const { scope } = ctx;
  const parsed = templateFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };
  const d = await db(scope);
  const existing = await d.select({ position: processTemplates.position }).from(processTemplates).where(eq(processTemplates.workspaceId, scope.workspaceId));
  const position = existing.reduce((m, t) => Math.max(m, t.position + 1), 0);
  await d.insert(processTemplates).values({ ...parsed.data, workspaceId: scope.workspaceId, ownerId: scope.userId, position });
  refresh();
  return { ok: true };
}

export async function updateProcessTemplate(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const { scope } = ctx;
  const { tpl } = await ownedTemplate(formData.get("id"));
  const parsed = templateFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };
  const d = await db(scope);
  await d.update(processTemplates).set(parsed.data).where(and(eq(processTemplates.id, tpl.id), eq(processTemplates.workspaceId, tpl.workspaceId)));
  refresh();
  return { ok: true };
}

/** Deleting a process leaves the projects made from it as they are. */
export async function deleteProcessTemplate(formData: FormData) {
  const { scope } = await requireManager();
  const { tpl } = await ownedTemplate(formData.get("id"));
  const d = await db(scope);
  await d.delete(processTemplates).where(and(eq(processTemplates.id, tpl.id), eq(processTemplates.workspaceId, tpl.workspaceId)));
  refresh();
}

const stageName = z.string().trim().min(1, "Name the stage.").max(60);

export async function addTemplateStage(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const { scope } = ctx;
  const { tpl } = await ownedTemplate(formData.get("templateId"));
  const name = stageName.safeParse(formData.get("name"));
  if (!name.success) return { error: firstError(name.error) };
  const d = await db(scope);
  const existing = await d.select({ position: templateStages.position }).from(templateStages).where(and(eq(templateStages.templateId, tpl.id), eq(templateStages.workspaceId, tpl.workspaceId)));
  const position = existing.reduce((m, s) => Math.max(m, s.position + 1), 0);
  await d.insert(templateStages).values({ workspaceId: sql`(select workspace_id from process_templates where id = ${tpl.id})`, templateId: tpl.id, name: name.data, position });
  refresh();
  return { ok: true };
}

export async function renameTemplateStage(id: string, name: string) {
  const { scope } = await requireManager();
  const stage = await ownedTemplateStage(id);
  const next = stageName.parse(name);
  const d = await db(scope);
  await d.update(templateStages).set({ name: next }).where(and(eq(templateStages.id, stage.id), eq(templateStages.workspaceId, stage.workspaceId)));
  await renameRuleStage({ templateId: stage.templateId }, stage.name, next);
  refresh();
}

export async function shiftTemplateStage(id: string, direction: -1 | 1) {
  const { scope } = await requireManager();
  const stage = await ownedTemplateStage(id);
  const d = await db(scope);
  const all = await d.select().from(templateStages).where(and(eq(templateStages.templateId, stage.templateId), eq(templateStages.workspaceId, stage.workspaceId))).orderBy(asc(templateStages.position));
  const i = all.findIndex((s) => s.id === stage.id);
  const other = all[i + direction];
  if (!other) return;
  await d.transaction(async (tx) => {
    await tx.update(templateStages).set({ position: other.position }).where(and(eq(templateStages.id, stage.id), eq(templateStages.workspaceId, stage.workspaceId)));
    await tx.update(templateStages).set({ position: stage.position }).where(and(eq(templateStages.id, other.id), eq(templateStages.workspaceId, other.workspaceId)));
  });
  refresh();
}

export async function deleteTemplateStage(id: string) {
  const { scope } = await requireManager();
  const stage = await ownedTemplateStage(id);
  const d = await db(scope);
  await d.delete(templateStages).where(and(eq(templateStages.id, stage.id), eq(templateStages.workspaceId, stage.workspaceId)));
  // Its rules would never fire again: they're switched off, still there to edit.
  await disableRulesForStage({ templateId: stage.templateId }, stage.name);
  refresh();
}

const taskFields = z.object({
  title: z.string().trim().min(1, "Write the checklist item.").max(200),
  priority: z.enum(PRIORITIES).default("medium"),
  dueOffsetDays: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : null))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 365), "Due after 0 to 365 days."),
});

export async function addTemplateTask(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const { scope } = ctx;
  const stage = await ownedTemplateStage(String(formData.get("stageId") ?? ""));
  const parsed = taskFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };
  const d = await db(scope);
  const existing = await d.select({ position: templateStageTasks.position }).from(templateStageTasks).where(and(eq(templateStageTasks.stageId, stage.id), eq(templateStageTasks.workspaceId, stage.workspaceId)));
  const position = existing.reduce((m, t) => Math.max(m, t.position + 1), 0);
  await d.insert(templateStageTasks).values({ ...parsed.data, workspaceId: sql`(select workspace_id from template_stages where id = ${stage.id})`, stageId: stage.id, position });
  refresh();
  return { ok: true };
}

/** Deletes at once and returns the item, so Undo can put it back. */
export async function deleteTemplateTask(id: string) {
  const { scope } = await requireManager();
  const task = await ownedTemplateTask(id);
  const d = await db(scope);
  await d.delete(templateStageTasks).where(and(eq(templateStageTasks.id, task.id), eq(templateStageTasks.workspaceId, task.workspaceId)));
  refresh();
  return task;
}

export async function restoreTemplateTask(snapshot: typeof templateStageTasks.$inferSelect) {
  const { scope } = await requireManager();
  await ownedTemplateStage(snapshot.stageId);
  const d = await db(scope);
  await d.insert(templateStageTasks).values(snapshot).onConflictDoNothing();
  refresh();
}
