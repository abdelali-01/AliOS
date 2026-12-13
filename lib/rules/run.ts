import "server-only";
import type { TenantScope } from "../scope";
import { notifyAssignedDue } from "../inbox";
import { and, asc, desc, eq, inArray, max, ne } from "drizzle-orm";
import { db, schema } from "../db";
import { todayISO } from "../dates";
import { getSettings } from "../data-docs";
// Not lib/lockout.ts: it imports next/navigation, which can't load outside
// Next (npm test). Same rule as its workspaceLocked().
import { planState } from "../subscriptions";
import { isLockedOut } from "../standing";
import { getProject, getProjectHealth } from "../data-projects";
import { notifyDue } from "../notifications";
import { changeStatus, enterStage, logProjectActivity, nextStageId } from "../project-process";
import { conditionsMet, fillText, MAX_DEPTH, sweepKey, triggerMatches, type ProjectEvent, type RuleEffect } from "./engine";
import { SWEEP_TRIGGERS, describeAction, sameStage, type RuleAction } from "./types";
import type { Project, ProjectRule } from "../db/schema";

const { projectRules, ruleRuns, notifications, projectStages, projects, deals, projectActivity, tasks, timeEntries, expenses, settings } = schema;

/**
 * The last time anyone worked on the project: a task done, time logged, money
 * spent, or a change to it. Its own rules firing doesn't count.
 */
// scoped: time on a project the rules engine loaded through its workspace
async function lastWorkedOn(projectId: string) {
  const d = await db("system");
  const [[a], [t], [e], [x]] = await Promise.all([
    d.select({ at: max(projectActivity.createdAt) }).from(projectActivity).where(and(eq(projectActivity.projectId, projectId), ne(projectActivity.kind, "rule"))),
    d.select({ at: max(tasks.completedAt) }).from(tasks).where(eq(tasks.projectId, projectId)),
    d.select({ at: max(timeEntries.startedAt) }).from(timeEntries).where(eq(timeEntries.projectId, projectId)),
    d.select({ at: max(expenses.createdAt) }).from(expenses).where(eq(expenses.projectId, projectId)),
  ]);
  const times = [a?.at, t?.at, e?.at, x?.at].filter((v): v is Date => !!v).map((v) => v.getTime());
  return times.length ? new Date(Math.max(...times)) : null;
}

async function stageName(project: Project) {
  if (!project.currentStageId) return null;
  const d = await db({ workspaceId: project.workspaceId, userId: project.ownerId });
  const [row] = await d.select({ name: projectStages.name }).from(projectStages).where(and(eq(projectStages.id, project.currentStageId), eq(projectStages.workspaceId, project.workspaceId)));
  return row?.name ?? null;
}

/**
 * Runs one rule for one occurrence. The rule_runs row is claimed first, so a
 * rule fires once per event key even if two requests race. Returns the events
 * its actions caused, for chaining, or null if it already fired for this key.
 */
async function fire(rule: ProjectRule, project: Project, eventKey: string, effects?: RuleEffect[]): Promise<ProjectEvent[] | null> {
  // A rule acts in its project's workspace, as the person who made the rule.
  // Automation set up for the workspace: it may touch money (e.g. an invoice rule), so it acts as an admin.
  const scope: TenantScope = { workspaceId: project.workspaceId, userId: rule.ownerId, role: "admin" };
  const d = await db(scope);
  const [run] = await d.insert(ruleRuns).values({ workspaceId: scope.workspaceId, ruleId: rule.id, projectId: project.id, eventKey }).onConflictDoNothing().returning();
  if (!run) return null;

  const caused: ProjectEvent[] = [];
  const done: string[] = [];
  let current = project;
  for (const action of rule.actions as RuleAction[]) {
    const fresh = await getProject(scope, project.id);
    if (!fresh) break;
    current = fresh;
    if (action.type === "set_status") {
      if (await changeStatus(current, action.status, null)) {
        done.push(describeAction(action));
        caused.push({ type: "status.changed", key: `status:${run.id}:${action.status}`, status: action.status });
      }
    } else if (action.type === "move_stage") {
      const targetId =
        action.to === "next"
          ? await nextStageId(current)
          : (await d.select().from(projectStages).where(and(eq(projectStages.projectId, current.id), eq(projectStages.workspaceId, scope.workspaceId)))).find((s) => sameStage(s.name, action.to))?.id ?? null;
      if (targetId && targetId !== current.currentStageId) {
        const { moved, stage } = await enterStage(current, targetId, null);
        if (moved) {
          done.push(`moved to “${stage.name}”`);
          caused.push({ type: "stage.entered", key: `stage:${run.id}:${stage.id}`, stage: stage.name });
        }
      }
    } else if (action.type === "notify") {
      const after = (await getProject(scope, project.id)) ?? current;
      const vars = { project: after.name, stage: await stageName(after) };
      await d.insert(notifications).values({
        workspaceId: scope.workspaceId,
        ownerId: project.ownerId,
        projectId: project.id,
        title: fillText(action.title, vars),
        body: action.body ? fillText(action.body, vars) : null,
        // To the rule that sent it, with what it did in "Recently fired".
        href: `/projects/${project.id}?tab=rules`,
      });
      done.push("sent a notification");
    }
  }
  const result = done.length ? done.join(", ") : "nothing to change";
  await d.update(ruleRuns).set({ result }).where(and(eq(ruleRuns.id, run.id), eq(ruleRuns.workspaceId, scope.workspaceId)));
  await d.update(projectRules).set({ lastFiredAt: new Date() }).where(and(eq(projectRules.id, rule.id), eq(projectRules.workspaceId, scope.workspaceId)));
  await logProjectActivity(project.id, "rule", `Rule “${rule.name}”: ${result}`, null);
  if (done.length) effects?.push({ rule: rule.name, result });
  return caused;
}

// scoped: rules of a project the rules engine loaded through its workspace
async function enabledRules(projectId: string) {
  const d = await db("system");
  return d
    .select()
    .from(projectRules)
    .where(and(eq(projectRules.projectId, projectId), eq(projectRules.enabled, true)))
    .orderBy(asc(projectRules.position), asc(projectRules.createdAt));
}

/** Tells a project's rules that something happened. Never throws: a broken rule mustn't break the save. */
/** Runs the rules an event triggers. Returns what they did, so the screen can say so. */
export async function emitProjectEvent(
  scope: TenantScope,
  projectId: string | null | undefined,
  event: ProjectEvent,
  depth = 0,
  effects: RuleEffect[] = [],
): Promise<RuleEffect[]> {
  if (!projectId || depth > MAX_DEPTH) return effects;
  try {
    const project = await getProject(scope, projectId);
    if (!project) return effects;
    const rules = (await enabledRules(project.id)).filter((r) => triggerMatches(r.trigger, event));
    for (const rule of rules) {
      const now = await getProject(scope, project.id);
      if (!now || !conditionsMet(rule.conditions, { status: now.status, stage: await stageName(now) })) continue;
      const caused = (await fire(rule, now, event.key, effects)) ?? [];
      for (const next of caused) await emitProjectEvent(scope, project.id, next, depth + 1, effects);
    }
  } catch (err) {
    console.error("[rules] event failed", event.type, err);
  }
  return effects;
}

/** An event on a client deal reaches the project it's linked to. */
export async function emitDealEvent(scope: TenantScope, dealId: string, event: ProjectEvent) {
  const d = await db(scope);
  const [deal] = await d.select({ projectId: deals.projectId }).from(deals).where(and(eq(deals.id, dealId), eq(deals.workspaceId, scope.workspaceId)));
  return emitProjectEvent(scope, deal?.projectId, event);
}

/** After a task is ticked: task.completed, and stage.tasks_done if it was the stage's last open task. */
export async function emitTaskDone(scope: TenantScope, taskId: string) {
  const d = await db(scope);
  const [task] = await d.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, scope.workspaceId)));
  if (!task?.projectId || !task.done) return [];
  const effects = await emitProjectEvent(scope, task.projectId, { type: "task.completed", key: `task:${task.id}:${task.completedAt?.getTime() ?? 0}` });
  if (!task.stageId) return effects;
  const [stage] = await d.select().from(projectStages).where(and(eq(projectStages.id, task.stageId), eq(projectStages.workspaceId, scope.workspaceId)));
  if (!stage) return effects;
  const siblings = await d.select({ done: tasks.done }).from(tasks).where(and(and(eq(tasks.projectId, task.projectId), eq(tasks.stageId, stage.id)), eq(tasks.workspaceId, scope.workspaceId)));
  if (siblings.every((t) => t.done)) {
    // Once per visit to the stage: re-entering it later can fire again.
    await emitProjectEvent(
      scope,
      task.projectId,
      { type: "stage.tasks_done", key: `stage-done:${stage.id}:${stage.enteredAt?.getTime() ?? 0}`, stage: stage.name },
      0,
      effects,
    );
  }
  return effects;
}

// ---- The sweep: time and metric triggers ----

/** Checks one project's time and metric rules. Safe to run as often as you like. */
export async function sweepProject(scope: TenantScope, projectId: string | null | undefined, today = todayISO()) {
  if (!projectId) return 0;
  try {
    const rules = (await enabledRules(projectId)).filter((r) => SWEEP_TRIGGERS.includes(r.trigger.type));
    if (!rules.length) return 0;
    const project = await getProject(scope, projectId);
    if (!project) return 0;
    const health = await getProjectHealth(scope, project, today);
    const last = await lastWorkedOn(project.id);
    let fired = 0;
    for (const rule of rules) {
      const now = (await getProject(scope, project.id)) ?? project;
      const key = sweepKey(rule.trigger, {
        today,
        ruleSince: todayISO(rule.createdAt),
        deadline: now.deadline,
        lastActivity: todayISO(last ?? now.createdAt),
        budget: now.budget,
        spent: health.spent,
        estimateHours: now.estimateHours,
        minutes: health.minutes,
        mrr: health.mrr,
      });
      if (!key || !conditionsMet(rule.conditions, { status: now.status, stage: await stageName(now) })) continue;
      const caused = await fire(rule, now, key);
      if (!caused) continue;
      fired++;
      for (const next of caused) await emitProjectEvent(scope, project.id, next, 1);
    }
    return fired;
  } catch (err) {
    console.error("[rules] sweep failed", projectId, err);
    return 0;
  }
}

/** Sweeps every live project of an owner. */
export async function runRuleSweep(scope: TenantScope, today = todayISO()) {
  const d = await db(scope);
  const live = await d
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.workspaceId, scope.workspaceId), inArray(projects.status, ["planning", "in_progress", "on_hold"])));
  for (const p of live) await sweepProject(scope, p.id, today);
  // And the reminders for whatever fell due.
  await notifyDue(scope).catch((err) => console.error("[notify] due reminders failed", err));
  // Assigned tasks due soon go to their assignee's Inbox (P3.6).
  await notifyAssignedDue(scope).catch((err) => console.error("[notify] assigned reminders failed", err));
  await d
    .insert(settings)
    .values({ workspaceId: scope.workspaceId, lastSweepAt: new Date() })
    .onConflictDoUpdate({ target: settings.workspaceId, set: { lastSweepAt: new Date() } });
}

/** At most every 10 minutes, from page loads. */
const SWEEP_EVERY_MS = 10 * 60_000;

export async function sweepIfDue(scope: TenantScope) {
  // A locked workspace changes nothing until it pays (P5.8).
  if (isLockedOut((await planState(scope)).terms)) return;
  const s = await getSettings(scope);
  if (s.lastSweepAt && Date.now() - s.lastSweepAt.getTime() < SWEEP_EVERY_MS) return;
  await runRuleSweep(scope);
}

// scoped: runs of a project the caller loaded through the workspace
export async function recentRuns(projectId: string, limit = 10) {
  const d = await db("system");
  return d
    .select({ id: ruleRuns.id, ruleId: ruleRuns.ruleId, result: ruleRuns.result, firedAt: ruleRuns.firedAt, ruleName: projectRules.name })
    .from(ruleRuns)
    .innerJoin(projectRules, eq(ruleRuns.ruleId, projectRules.id))
    .where(eq(ruleRuns.projectId, projectId))
    .orderBy(desc(ruleRuns.firedAt))
    .limit(limit);
}

