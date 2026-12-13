// Rule shapes and labels, shared by server and client code.
import { PROJECT_STATUS_LABEL, type ProjectStatus } from "../projects";

export const TRIGGER_TYPES = [
  "invoice.paid",
  "invoice.sent",
  "payment.recorded",
  "expense.added",
  "revenue.added",
  "stage.entered",
  "stage.tasks_done",
  "task.completed",
  "status.changed",
  "date.deadline_within",
  "date.no_activity",
  "date.schedule",
  "metric.spend_over_budget",
  "metric.hours_over_estimate",
  "metric.mrr_reached",
] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];

/** Which extra field a trigger needs. */
export type TriggerParam = "stage" | "status" | "days" | "weekday" | "pct" | "amount" | null;

export const TRIGGERS: Record<TriggerType, { label: string; group: string; param: TriggerParam }> = {
  "invoice.paid": { label: "a linked invoice is paid in full", group: "Money", param: null },
  "invoice.sent": { label: "a linked invoice is sent", group: "Money", param: null },
  "payment.recorded": { label: "a payment arrives from the client", group: "Money", param: null },
  "expense.added": { label: "an expense is added", group: "Money", param: null },
  "revenue.added": { label: "income is recorded", group: "Money", param: null },
  "stage.entered": { label: "the project enters a stage", group: "Process", param: "stage" },
  "stage.tasks_done": { label: "every task in a stage is done", group: "Process", param: "stage" },
  "task.completed": { label: "a task is completed", group: "Process", param: null },
  "status.changed": { label: "the status becomes", group: "Process", param: "status" },
  "date.deadline_within": { label: "the deadline is this many days away", group: "Time", param: "days" },
  "date.no_activity": { label: "nothing happens for this many days", group: "Time", param: "days" },
  "date.schedule": { label: "every week, on", group: "Time", param: "weekday" },
  "metric.spend_over_budget": { label: "spending passes this share of the budget", group: "Numbers", param: "pct" },
  "metric.hours_over_estimate": { label: "time logged passes this share of the estimate", group: "Numbers", param: "pct" },
  "metric.mrr_reached": { label: "monthly recurring income reaches", group: "Numbers", param: "amount" },
};

/** Triggers checked by the scheduled sweep rather than by an event. */
export const SWEEP_TRIGGERS: readonly TriggerType[] = [
  "date.deadline_within",
  "date.no_activity",
  "date.schedule",
  "metric.spend_over_budget",
  "metric.hours_over_estimate",
  "metric.mrr_reached",
];

export type RuleTrigger = {
  type: TriggerType;
  /** Stage by name, so a template's rules work on every project made from it. Empty: any stage. */
  stage?: string;
  status?: ProjectStatus;
  days?: number;
  /** 0 = Sunday … 6 = Saturday. */
  weekday?: number;
  pct?: number;
  amount?: number;
};

export type RuleConditions = {
  /** Only while the project has one of these statuses. */
  statuses?: ProjectStatus[];
  /** Only while the project is in this stage. */
  stage?: string;
};

export type RuleAction =
  | { type: "set_status"; status: ProjectStatus }
  | { type: "move_stage"; to: "next" | string }
  | { type: "notify"; title: string; body?: string };

export const ACTION_LABEL: Record<RuleAction["type"], string> = {
  set_status: "Set the status to",
  move_stage: "Move to stage",
  notify: "Notify me",
};

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function isTriggerType(v: string): v is TriggerType {
  return (TRIGGER_TYPES as readonly string[]).includes(v);
}

export function sameStage(a: string | null | undefined, b: string | null | undefined) {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** "When a linked invoice is paid in full" with its parameter filled in. */
export function describeTrigger(t: RuleTrigger) {
  const base = TRIGGERS[t.type]?.label ?? t.type;
  switch (TRIGGERS[t.type]?.param) {
    case "stage":
      return t.stage ? base.replace("a stage", `“${t.stage}”`) : base;
    case "status":
      return `${base} ${t.status ? PROJECT_STATUS_LABEL[t.status] : "…"}`;
    case "days":
      return t.type === "date.deadline_within" ? `the deadline is ${t.days ?? "?"} days away` : `nothing happens for ${t.days ?? "?"} days`;
    case "weekday":
      return `${base} ${WEEKDAYS[t.weekday ?? 1]}`;
    case "pct":
      return base.replace("this share", `${t.pct ?? 100}%`);
    case "amount":
      return `${base} ${(t.amount ?? 0).toLocaleString("fr-FR")}`;
    default:
      return base;
  }
}

export function describeAction(a: RuleAction) {
  if (a.type === "set_status") return `set the status to ${PROJECT_STATUS_LABEL[a.status] ?? a.status}`;
  if (a.type === "move_stage") return a.to === "next" ? "move to the next stage" : `move to “${a.to}”`;
  return `notify me: “${a.title}”`;
}

export function describeConditions(c: RuleConditions) {
  const parts: string[] = [];
  if (c.statuses?.length) parts.push(`the status is ${c.statuses.map((s) => PROJECT_STATUS_LABEL[s]).join(" or ")}`);
  if (c.stage) parts.push(`the stage is “${c.stage}”`);
  return parts.join(" and ");
}
