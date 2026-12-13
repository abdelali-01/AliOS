"use server";

import { readNotification } from "@/lib/inbox";
import { refresh } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { managerOrError, requireManager } from "@/lib/manager";
import { getProject } from "@/lib/data-projects";
import { sweepProject } from "@/lib/rules/run";
import { PROJECT_STATUSES } from "@/lib/projects";
import { TRIGGER_TYPES, type RuleAction, type RuleConditions, type RuleTrigger } from "@/lib/rules/types";
import type { FormState } from "./auth";

const { projectRules, processTemplates, notifications } = schema;

const firstError = (e: z.ZodError) => e.issues[0]?.message ?? "Check the rule and try again.";

const num = (min: number, max: number, message: string) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? undefined : Number(v)))
    .refine((v) => v === undefined || (Number.isFinite(v) && v >= min && v <= max), message);

const ruleFields = z.object({
  name: z.string().trim().min(1, "Name the rule.").max(80),
  triggerType: z.enum(TRIGGER_TYPES, "Pick what starts the rule."),
  triggerStage: z.string().trim().max(60).optional(),
  triggerStatus: z.enum(PROJECT_STATUSES).optional().or(z.literal("")),
  triggerDays: num(0, 365, "Days must be 0 to 365."),
  triggerWeekday: num(0, 6, "Pick a weekday."),
  triggerPct: num(1, 1000, "Use a percentage from 1 to 1000."),
  triggerAmount: num(1, 1e12, "Enter a positive amount."),
  condStage: z.string().trim().max(60).optional(),
  actions: z.string().transform((v, ctx) => {
    try {
      return JSON.parse(v) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Add at least one action." });
      return z.NEVER;
    }
  }),
});

const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("set_status"), status: z.enum(PROJECT_STATUSES) }),
  z.object({ type: z.literal("move_stage"), to: z.string().trim().min(1, "Pick the stage to move to.").max(60) }),
  z.object({ type: z.literal("notify"), title: z.string().trim().min(1, "Write the notification.").max(140), body: z.string().trim().max(300).optional() }),
]);

/** Where a rule lives: one project, or a template (copied to new projects). */
async function owner(formData: FormData) {
  const { user, scope } = await requireWorkspace();
  const projectId = String(formData.get("projectId") ?? "") || null;
  const templateId = String(formData.get("templateId") ?? "") || null;
  const d = await db(scope);
  if (projectId) {
    if (!(await getProject(scope, projectId))) throw new Error("Project not found");
    return { user, scope, projectId, templateId: null };
  }
  const parsed = z.uuid().safeParse(templateId);
  if (!parsed.success) throw new Error("Process not found");
  const [tpl] = await d.select({ id: processTemplates.id }).from(processTemplates).where(and(eq(processTemplates.id, parsed.data), eq(processTemplates.workspaceId, scope.workspaceId)));
  if (!tpl) throw new Error("Process not found");
  return { user, scope, projectId: null, templateId: tpl.id };
}

export async function saveRule(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const { scope } = ctx;
  const where = await owner(formData);
  const raw = Object.fromEntries(formData);
  const parsed = ruleFields.safeParse(raw);
  if (!parsed.success) return { error: firstError(parsed.error) };
  const f = parsed.data;
  const actions = z.array(actionSchema).min(1, "Add at least one action.").max(5).safeParse(f.actions);
  if (!actions.success) return { error: firstError(actions.error) };

  const trigger: RuleTrigger = { type: f.triggerType };
  if (f.triggerStage) trigger.stage = f.triggerStage;
  if (f.triggerStatus) trigger.status = f.triggerStatus;
  if (f.triggerDays !== undefined) trigger.days = f.triggerDays;
  if (f.triggerWeekday !== undefined) trigger.weekday = f.triggerWeekday;
  if (f.triggerPct !== undefined) trigger.pct = f.triggerPct;
  if (f.triggerAmount !== undefined) trigger.amount = f.triggerAmount;
  const need: Partial<Record<string, keyof RuleTrigger>> = {
    "status.changed": "status",
    "date.deadline_within": "days",
    "date.no_activity": "days",
    "date.schedule": "weekday",
    "metric.spend_over_budget": "pct",
    "metric.hours_over_estimate": "pct",
    "metric.mrr_reached": "amount",
  };
  const missing = need[f.triggerType];
  if (missing && trigger[missing] === undefined) return { error: "Fill in the detail for what starts the rule." };

  const statuses = formData.getAll("condStatuses").map(String);
  const conditions: RuleConditions = {};
  const validStatuses = z.array(z.enum(PROJECT_STATUSES)).safeParse(statuses);
  if (validStatuses.success && validStatuses.data.length) conditions.statuses = validStatuses.data;
  if (f.condStage) conditions.stage = f.condStage;

  const values = { name: f.name, trigger, conditions, actions: actions.data as RuleAction[] };
  const d = await db(scope);
  const id = String(formData.get("id") ?? "");
  if (id) {
    const ruleId = z.uuid().parse(id);
    await d
      .update(projectRules)
      .set(values)
      .where(
        and(
          eq(projectRules.id, ruleId),
          eq(projectRules.workspaceId, where.scope.workspaceId),
          where.projectId ? eq(projectRules.projectId, where.projectId) : eq(projectRules.templateId, where.templateId!),
        ),
      );
  } else {
    await d.insert(projectRules).values({ ...values, workspaceId: where.scope.workspaceId, ownerId: where.user.id, projectId: where.projectId, templateId: where.templateId });
  }
  // A new time or metric rule may already apply.
  if (where.projectId) await sweepProject(where.scope, where.projectId);
  refresh();
  return { ok: true };
}

async function ownRule(id: string) {
  const { user, scope } = await requireWorkspace();
  return { user, where: and(eq(projectRules.id, z.uuid().parse(id)), eq(projectRules.workspaceId, scope.workspaceId)) };
}

export async function setRuleEnabled(id: string, enabled: boolean) {
  const { scope } = await requireManager();
  const { where } = await ownRule(id);
  const d = await db(scope);
  // scoped: `where` from ownRule already holds the workspace filter
  await d.update(projectRules).set({ enabled }).where(where);
  refresh();
}

export async function deleteRule(id: string) {
  const { scope } = await requireManager();
  const { where } = await ownRule(id);
  const d = await db(scope);
  // scoped: `where` from ownRule already holds the workspace filter
  await d.delete(projectRules).where(where);
  refresh();
}

/** Runs the time and number rules now instead of waiting for the next sweep. */
export async function checkRulesNow(projectId: string) {
  const { scope } = await requireWorkspace();
  if (!(await getProject(scope, projectId))) throw new Error("Project not found");
  const fired = await sweepProject(scope, projectId);
  refresh();
  return fired;
}

// ---- Notifications ----

export async function markNotificationRead(id: string) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  await d
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, z.uuid().parse(id)), and(eq(notifications.workspaceId, scope.workspaceId), eq(notifications.ownerId, scope.userId)), isNull(notifications.readAt)));
  refresh();
}

export async function markAllNotificationsRead() {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  await d.update(notifications).set({ readAt: new Date() }).where(and(and(eq(notifications.workspaceId, scope.workspaceId), eq(notifications.ownerId, scope.userId)), isNull(notifications.readAt)));
  refresh();
}

/** "Mark as read" on one Inbox entry. */
export async function markOneRead(formData: FormData) {
  const { scope } = await requireWorkspace();
  await readNotification(scope, String(formData.get("id") ?? ""));
  refresh();
}
