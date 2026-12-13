import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import type { TenantScope } from "./scope";
import { OpError } from "./ops/errors";
import { usage } from "./limits";
import { planOf, planState } from "./subscriptions";
import { canSeeMoney } from "./team";
import { isPeriod, isPlanId, limitsFor, overLimits, PLANS, plansFor, type Overage, type Period, type PlanId } from "./plans";
import { formatBytes } from "./files";
import { t } from "./i18n";

// Changing plan (P5): who may, what fits, and how it's applied.
// BILLING_MODE=free switches the plan at once (dev, the demo, the private beta).
// BILLING_MODE=live takes payment first (P5.4, lib/checkout.ts): by card through
// SlickPay, or by hand with an uploaded receipt; the paid checkout applies the
// change. Unset, the buttons say payment is coming and nothing changes.

export type BillingMode = "free" | "live" | "off";
export const billingMode = (): BillingMode => (process.env.BILLING_MODE === "free" ? "free" : process.env.BILLING_MODE === "live" ? "live" : "off");

const MONTH = 30 * 86_400_000;
/** The most seats one workspace can buy here; more is a conversation. */
export const MAX_SEATS = 50;
const YEAR = 365 * 86_400_000;

/** The workspace's kind: which plans it can be on. */
// scoped: one workspace's kind by its id, the caller's own workspace
async function kindOf(workspaceId: string): Promise<"personal" | "team"> {
  const [ws] = await (await db("system")).select({ kind: schema.workspaces.kind }).from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
  return ws?.kind === "team" ? "team" : "personal";
}

/** What the workspace uses that counts against a plan: open projects, files, and seats (members and open invites). */
export async function usageNow(scope: TenantScope) {
  const u = await usage(scope);
  return { openProjects: u.openProjects, storage: u.storage, seats: u.members + u.pendingInvites };
}

/** What doesn't fit each plan this workspace could move to, for the plan cards and the dialog. */
export async function blockersByPlan(scope: TenantScope, kind: "personal" | "team", seats: number): Promise<Partial<Record<PlanId, Overage[]>>> {
  const u = await usageNow(scope);
  return Object.fromEntries(plansFor(kind).map((p) => [p, overLimits(u, limitsFor(p, Math.max(seats, u.seats)))]));
}

/** One line per overage, as a checklist the person can work through. */
export function describeOverage(o: Overage): string {
  if (o.limit === "projects") return t("billing.over.projects", { used: o.used, allowed: o.allowed, n: o.used - o.allowed });
  if (o.limit === "storage") return t("billing.over.storage", { used: formatBytes(o.used), allowed: formatBytes(o.allowed) });
  return t("billing.over.seats", { used: o.used, allowed: o.allowed });
}

/**
 * Whether this workspace's payer may move to a plan, period and seat count, and
 * what they'd get: the checks changePlan and a paid checkout (lib/checkout.ts)
 * share. Throws an OpError saying why not.
 */
export async function checkPlanChange(scope: TenantScope, input: { plan: unknown; period: unknown; seats?: unknown }, now = new Date()) {
  if (!canSeeMoney(scope.role)) throw new OpError(t("billing.ownersOnly"));
  if (!isPlanId(input.plan) || !isPeriod(input.period)) throw new OpError(t("billing.unknownPlan"));
  const plan: PlanId = input.plan;
  const period: Period = input.period;
  const kind = await kindOf(scope.workspaceId);
  if (!plansFor(kind).includes(plan)) throw new OpError(kind === "team" ? t("billing.teamOnlyTeam") : t("billing.personalNoTeam"));

  const { sub, coveredBy, payer } = await planState(scope, now);
  // A Team seat already pays for this personal workspace: nothing to buy (lib/coverage.ts).
  if (coveredBy) throw new OpError(t("billing.coveredBySeat", { team: coveredBy.name }));
  if (!payer?.isYou) throw new OpError(t("billing.payerOnly", { name: payer?.name ?? "" }));
  // Their Team plan covers Personal too: it's changed from the team, where the seats are.
  if (kind === "personal" && planOf(sub) === "team") throw new OpError(t("billing.teamFromTeam"));
  const u = await usageNow(scope);
  // Team is bought per seat (P5.10): the number asked for, never below the seats in use or the plan's minimum.
  let seats = 1;
  if (PLANS[plan].perSeat) {
    const asked = input.seats === undefined || input.seats === null || input.seats === "" ? Math.max(sub.seats, u.seats) : Number(input.seats);
    if (!Number.isInteger(asked) || asked < 1 || asked > MAX_SEATS) throw new OpError(t("billing.seatsInvalid", { max: MAX_SEATS }));
    if (asked < PLANS[plan].minSeats) throw new OpError(t("billing.seatsMin", { plan: PLANS[plan].name, n: PLANS[plan].minSeats }));
    if (asked < u.seats) throw new OpError(t("billing.seatsInUse", { n: u.seats }));
    seats = asked;
  }
  const over = overLimits(u, limitsFor(plan, seats));
  if (over.length) throw new OpError(t("billing.doesntFit", { plan: PLANS[plan].name, list: over.map(describeOverage).join(" ") }));
  return { plan, period, seats, sub };
}

/**
 * Moves the plan this workspace runs on to a plan and period. Plans are the
 * payer's (lib/subscriptions.ts): only the person the workspace is billed to
 * changes it, and the plan must suit the workspace and everything must fit
 * it. A Team subscriber changes Team from their team, not from Personal. A
 * trial ends and the plan starts today. Logged in the admin log as plan.switch.
 */
export async function changePlan(scope: TenantScope, input: { plan: unknown; period: unknown; seats?: unknown }, actorEmail: string, now = new Date()) {
  if (!canSeeMoney(scope.role)) throw new OpError(t("billing.ownersOnly"));
  if (billingMode() !== "free") throw new OpError(t("billing.paySoon"));
  const { plan, period, seats, sub } = await checkPlanChange(scope, input, now);
  const from = planOf(sub);
  const sys = await db("system");
  // scoped: the caller's own subscription row, after the payer check above
  await sys.transaction(async (tx) => {
    await tx
      .update(schema.subscriptions)
      .set({ plan, period, seats, status: "active", trialEndsAt: null, currentPeriodEnd: new Date(now.getTime() + (period === "year" ? YEAR : MONTH)), updatedAt: now })
      .where(eq(schema.subscriptions.userId, scope.userId));
    await tx.insert(schema.adminAudit).values({
      actorId: scope.userId,
      actorEmail,
      action: "plan.switch",
      targetType: "user",
      targetId: scope.userId,
      detail: { from, to: plan, period, seats, seatsBefore: sub.seats, wasTrial: sub.status === "trialing", mode: "free", workspaceId: scope.workspaceId },
    });
  });
  return { plan, period, from, seats, seatsBefore: sub.seats };
}
