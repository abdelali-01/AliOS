// Plans, prices and limits (P5), as Ali decided them in P5.1 (2026-11-25).
// Pure: the subscription row (lib/subscriptions.ts) says which plan a workspace
// is on; this says what that plan costs and allows. Change a number here, not
// in the code that enforces it.

export const PLAN_IDS = ["solo", "pro", "team"] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export const PERIODS = ["month", "year"] as const;
export type Period = (typeof PERIODS)[number];
export const SUBSCRIPTION_STATUSES = ["trialing", "active", "grace", "locked"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

const GB = 1024 ** 3;

export type Plan = {
  id: PlanId;
  name: string;
  /** In DZD, per seat for Team. */
  price: Record<Period, number>;
  /** Seats it starts with and can't go below. Solo and Pro have exactly one. */
  minSeats: number;
  /** Seats can be bought (Team). */
  perSeat: boolean;
  /** Open projects (live statuses; delivered and archived don't count). Per seat for Team. */
  projects: number;
  /** Uploaded files, in bytes. Per seat for Team, pooled across the workspace. */
  storage: number;
  /** The Library (shared templates and resources). */
  library: boolean;
  /** AI connections (Claude, ChatGPT) through MCP, read and write. */
  ai: boolean;
};

/** Yearly is 2 months free: pay 10 months, get 12. */
const yearly = (monthly: number) => monthly * 10;

export const PLANS: Record<PlanId, Plan> = {
  solo: { id: "solo", name: "Solo", price: { month: 900, year: yearly(900) }, minSeats: 1, perSeat: false, projects: 3, storage: 1 * GB, library: false, ai: true },
  pro: { id: "pro", name: "Pro", price: { month: 1900, year: yearly(1900) }, minSeats: 1, perSeat: false, projects: 10, storage: 3 * GB, library: true, ai: true },
  team: { id: "team", name: "Team", price: { month: 1500, year: yearly(1500) }, minSeats: 2, perSeat: true, projects: 10, storage: 3 * GB, library: true, ai: true },
};

/**
 * What a trial runs on: Solo's limits for a personal workspace (Ali, 2026-11-25:
 * the trial shows the entry plan, and Pro is the upgrade), Team's for a team.
 * The database trigger does the same (migration 0020).
 */
export const TRIAL_PLAN: Record<"personal" | "team", PlanId> = { personal: "solo", team: "team" };

/** The plans a kind of workspace can be on: Solo and Pro are personal, Team is for teams. */
export function plansFor(kind: "personal" | "team"): PlanId[] {
  return kind === "team" ? ["team"] : ["solo", "pro"];
}

/** Where a plan stands against another: a bigger plan is an upgrade. */
const RANK: Record<PlanId, number> = { solo: 0, pro: 1, team: 2 };
export const isUpgrade = (from: PlanId, to: PlanId) => RANK[to] > RANK[from];

/** The plan to suggest when this one is full, if there is one for this kind of workspace. */
export function nextPlan(plan: PlanId): PlanId | null {
  return plan === "solo" ? "pro" : null;
}

/** What a workspace uses, for checking a plan change. */
export type UsageNow = { openProjects: number; storage: number; seats: number };
export type Overage = { limit: "projects" | "storage" | "seats"; used: number; allowed: number };

/**
 * What doesn't fit a plan: a downgrade waits until everything fits, so nothing
 * is ever hidden or deleted by changing plan.
 */
export function overLimits(u: UsageNow, l: Limits): Overage[] {
  const out: Overage[] = [];
  if (u.openProjects > l.projects) out.push({ limit: "projects", used: u.openProjects, allowed: l.projects });
  if (u.storage > l.storage) out.push({ limit: "storage", used: u.storage, allowed: l.storage });
  if (u.seats > l.seats) out.push({ limit: "seats", used: u.seats, allowed: l.seats });
  return out;
}

/** The share of a limit used, 0 to 1. */
export const share = (used: number, limit: number) => (limit > 0 ? Math.min(used / limit, 1) : 1);

export const isPlanId = (v: unknown): v is PlanId => (PLAN_IDS as readonly unknown[]).includes(v);
export const isPeriod = (v: unknown): v is Period => (PERIODS as readonly unknown[]).includes(v);

export type Limits = { seats: number; projects: number; storage: number; library: boolean; ai: boolean };

/** A workspace's limits on a plan with this many seats. Team's grow with every seat. */
export function limitsFor(plan: PlanId, seats: number): Limits {
  const p = PLANS[plan];
  const n = p.perSeat ? Math.max(seats, p.minSeats) : p.minSeats;
  return { seats: n, projects: p.projects * n, storage: p.storage * n, library: p.library, ai: p.ai };
}

/** What a plan costs for a period and seat count, in DZD. */
export function priceFor(plan: PlanId, period: Period, seats = 1): number {
  const p = PLANS[plan];
  return p.price[period] * (p.perSeat ? Math.max(seats, p.minSeats) : 1);
}
