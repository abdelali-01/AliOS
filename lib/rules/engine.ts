// Pure rule logic: no database, so it can be unit tested.
import { daysBetween } from "../dates";
import type { ProjectStatus } from "../projects";
import { sameStage, type RuleConditions, type RuleTrigger, type TriggerType } from "./types";

export type ProjectEvent = {
  type: TriggerType;
  /** Identifies this occurrence: a rule fires once per key. */
  key: string;
  /** The stage involved, by name (stage.entered, stage.tasks_done). */
  stage?: string;
  status?: ProjectStatus;
};

/** Does this event set off this trigger? */
export function triggerMatches(t: RuleTrigger, e: ProjectEvent): boolean {
  if (t.type !== e.type) return false;
  if (t.type === "stage.entered" || t.type === "stage.tasks_done") return !t.stage || sameStage(t.stage, e.stage);
  if (t.type === "status.changed") return !t.status || t.status === e.status;
  return true;
}

/** Are the "only if" conditions true for the project right now? */
export function conditionsMet(c: RuleConditions, state: { status: string; stage: string | null }): boolean {
  if (c.statuses?.length && !c.statuses.includes(state.status as ProjectStatus)) return false;
  if (c.stage && !sameStage(c.stage, state.stage)) return false;
  return true;
}

/** Fills {project} and {stage} in a notification. */
export function fillText(text: string, vars: { project: string; stage: string | null }) {
  return text.replaceAll("{project}", vars.project).replaceAll("{stage}", vars.stage ?? "no stage");
}

export type SweepState = {
  today: string;
  /** The day the rule was created: schedules don't fire for weeks before it. */
  ruleSince: string;
  deadline: string | null;
  /** Last day anything happened on the project. */
  lastActivity: string | null;
  budget: number | null;
  spent: number;
  estimateHours: number | null;
  minutes: number;
  mrr: number;
};

/** The weekday (0 = Sunday) of an ISO day. */
function weekdayOf(iso: string) {
  return new Date(`${iso}T12:00:00Z`).getUTCDay();
}

function minusDays(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/**
 * For time and metric triggers: the event key if the trigger is due now, else
 * null. Keys are stable, so a sweep that runs twice fires a rule once.
 */
export function sweepKey(t: RuleTrigger, s: SweepState): string | null {
  switch (t.type) {
    case "date.deadline_within": {
      if (!s.deadline || t.days === undefined) return null;
      const left = daysBetween(s.today, s.deadline);
      return left >= 0 && left <= t.days ? `deadline:${s.deadline}:${t.days}` : null;
    }
    case "date.no_activity": {
      if (!s.lastActivity || !t.days) return null;
      return daysBetween(s.lastActivity, s.today) >= t.days ? `idle:${s.lastActivity}:${t.days}` : null;
    }
    case "date.schedule": {
      if (t.weekday === undefined) return null;
      // The latest such weekday on or before today, once per week.
      const back = (weekdayOf(s.today) - t.weekday + 7) % 7;
      const on = minusDays(s.today, back);
      return on >= s.ruleSince ? `week:${on}` : null;
    }
    case "metric.spend_over_budget": {
      if (!s.budget || !t.pct) return null;
      return s.spent >= (s.budget * t.pct) / 100 ? `spend:${s.budget}:${t.pct}` : null;
    }
    case "metric.hours_over_estimate": {
      if (!s.estimateHours || !t.pct) return null;
      return s.minutes >= (s.estimateHours * 60 * t.pct) / 100 ? `hours:${s.estimateHours}:${t.pct}` : null;
    }
    case "metric.mrr_reached": {
      if (!t.amount) return null;
      return s.mrr >= t.amount ? `mrr:${t.amount}` : null;
    }
    default:
      return null;
  }
}

/** Chained events stop here, so two rules can't trigger each other forever. */
export const MAX_DEPTH = 5;

/** What a rule did after an action, to show at that moment. */
export type RuleEffect = { rule: string; result: string };

/** "Rule “Deposit paid”: set the status to In progress", or one line for several. */
export function describeEffects(effects: RuleEffect[]): string | undefined {
  if (!effects.length) return undefined;
  if (effects.length === 1) return `Rule “${effects[0].rule}”: ${effects[0].result}`;
  return `${effects.length} rules ran: ${effects.map((e) => `“${e.rule}” ${e.result}`).join("; ")}`;
}
