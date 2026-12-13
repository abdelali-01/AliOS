// Projects constants, shared by server and client code.

import { daysBetween } from "./dates";

export const PROJECT_KINDS = ["product", "ops", "client", "other"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];

export const PROJECT_KIND_LABEL: Record<ProjectKind, string> = {
  product: "Product / SaaS",
  ops: "Business ops / goal",
  client: "Client delivery",
  other: "Other",
};

// One lifecycle from Won to the end. "done" is shown as Delivered; the key stays so rules keep working.
export const PROJECT_STATUSES = ["planning", "in_progress", "on_hold", "done", "maintenance", "archived"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  planning: "Planning",
  in_progress: "In progress",
  on_hold: "On hold",
  done: "Delivered",
  maintenance: "Maintenance",
  archived: "Archived",
};

/** Statuses that still need attention: shown first and counted for overdue work. */
export const LIVE_STATUSES: readonly ProjectStatus[] = ["planning", "in_progress", "on_hold", "maintenance"];

/** Statuses whose deadline still counts. Once delivered, in maintenance or archived, a past deadline is history, not lateness. */
export const CAN_BE_LATE: readonly ProjectStatus[] = ["planning", "in_progress", "on_hold"];

/**
 * Days left until the deadline (negative when late), or null when the deadline
 * doesn't count: there is none, or the work has been delivered.
 */
export function daysToDeadline(p: { status: string; deadline: string | null }, today: string): number | null {
  if (!p.deadline || !(CAN_BE_LATE as readonly string[]).includes(p.status)) return null;
  return daysBetween(today, p.deadline);
}

export const REVENUE_KINDS = ["one_off", "subscription"] as const;
export type RevenueKind = (typeof REVENUE_KINDS)[number];

export function isProjectStatus(v: string): v is ProjectStatus {
  return (PROJECT_STATUSES as readonly string[]).includes(v);
}

export function isProjectKind(v: string): v is ProjectKind {
  return (PROJECT_KINDS as readonly string[]).includes(v);
}

type HealthTask = { done: boolean; dueDate: string | null; stageId: string | null };

/**
 * Progress as the share of done tasks, with each stage weighted the same, so a
 * stage with 20 small tasks doesn't outweigh one with 3 big ones. Stages with
 * no tasks count as done once they're behind the current stage.
 */
export function projectProgress(
  stages: { id: string; position: number }[],
  tasks: HealthTask[],
  currentStageId: string | null,
): number {
  if (!stages.length) {
    if (!tasks.length) return 0;
    return Math.round((tasks.filter((t) => t.done).length / tasks.length) * 100);
  }
  const current = stages.find((s) => s.id === currentStageId)?.position ?? -1;
  let sum = 0;
  for (const stage of stages) {
    const own = tasks.filter((t) => t.stageId === stage.id);
    if (own.length) sum += own.filter((t) => t.done).length / own.length;
    else if (stage.position < current) sum += 1;
  }
  return Math.round((sum / stages.length) * 100);
}

/** Subscription income over the last 30 days, a simple monthly run rate. */
export function monthlyRecurring(revenue: { kind: string; amount: number; receivedOn: string }[], today: string): number {
  const from = new Date(`${today}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 30);
  const since = from.toISOString().slice(0, 10);
  return revenue.filter((r) => r.kind === "subscription" && r.receivedOn > since && r.receivedOn <= today).reduce((s, r) => s + r.amount, 0);
}

/**
 * Undoing a move that won a lead puts its old fields back, except the link to
 * the project that move created: tasks, time and expenses may have moved there,
 * and winning again must find that project rather than make a second one.
 */
export function keepWonProject<T extends Record<string, unknown>>(values: T, after: Record<string, unknown>): T {
  if (values.projectId || !after.projectId) return values;
  const { projectId: _dropped, ...rest } = values;
  void _dropped;
  return rest as T;
}
