// The founder price (hosted service, decided 2026-12-05). Pure, for checkout, Billing and tests.
// - Anyone whose payment's checkout starts before the window ends becomes a founder (subscriptions.founder_at).
// - A founder pays the founder price of the plan they're on (Solo 700, Pro 1,500; Team has none: list price).
// - The price stays as long as they never stop for more than FOUNDER_GRACE_DAYS after a paid period.
// - While the window is open, everyone checking out already pays it.

import type { PlanId } from "./plans";

export type FounderWindow = { endsAt: Date; prices: Partial<Record<PlanId, number>> };

/** 31 Dec 2026, end of day in Algiers. Changed in the admin console (platform_settings "founder"). */
export const FOUNDER_DEFAULT: FounderWindow = { endsAt: new Date("2026-12-31T23:59:59+01:00"), prices: { solo: 700, pro: 1500 } };
export const FOUNDER_GRACE_DAYS = 30;
const DAY = 86_400_000;

export const founderOpen = (w: FounderWindow, now = new Date()) => now < w.endsAt;

/** Whether a founder has stopped too long to keep the price. */
export function founderLapsed(sub: { currentPeriodEnd?: Date | null }, now = new Date()) {
  return !!sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() + FOUNDER_GRACE_DAYS * DAY < now.getTime();
}

/** Whether a checkout started now is charged the founder price. */
export function founderEligible(sub: { founderAt?: Date | null; currentPeriodEnd?: Date | null }, w: FounderWindow, now = new Date()) {
  if (founderOpen(w, now)) return true;
  return !!sub.founderAt && !founderLapsed(sub, now);
}

/** The founder price a month for a plan, if this subscription gets it. Never for a plan with seats. */
export function founderMonthly(plan: PlanId, sub: { founderAt?: Date | null; currentPeriodEnd?: Date | null }, w: FounderWindow, now = new Date()): number | null {
  const price = w.prices[plan];
  return price != null && founderEligible(sub, w, now) ? price : null;
}

/** Reads the stored window, falling back to the default for anything missing or broken. */
export function parseFounderWindow(value: unknown): FounderWindow {
  const v = (value ?? {}) as { endsAt?: unknown; prices?: Record<string, unknown> };
  const end = typeof v.endsAt === "string" ? new Date(v.endsAt) : null;
  const prices: Partial<Record<PlanId, number>> = { ...FOUNDER_DEFAULT.prices };
  if (v.prices && typeof v.prices === "object") {
    for (const plan of ["solo", "pro"] as const) {
      const n = v.prices[plan];
      if (typeof n === "number" && Number.isInteger(n) && n >= 0) prices[plan] = n;
    }
  }
  return { endsAt: end && !Number.isNaN(end.getTime()) ? end : FOUNDER_DEFAULT.endsAt, prices };
}
