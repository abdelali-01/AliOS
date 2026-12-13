// Where a workspace's subscription stands, from its dates (P3.10, P7.2). Pure,
// so the app's banner, the admin console and tests all read it the same way.

/** A trial past its end is over even before the lockout job runs. */
export type Standing = "trial" | "trial_ended" | "paid" | "expired" | "grace" | "locked";

type SubDates = { status: string; trialEndsAt: Date | null; currentPeriodEnd: Date | null };

export function standingOf(sub: SubDates, now = new Date()): Standing {
  if (sub.status === "locked") return "locked";
  if (sub.status === "grace") return "grace";
  if (sub.status === "active") return sub.currentPeriodEnd && sub.currentPeriodEnd < now ? "expired" : "paid";
  return sub.trialEndsAt && sub.trialEndsAt < now ? "trial_ended" : "trial";
}

const DAY = 86_400_000;

/** Days a paid workspace keeps working after its period ends (P5.7, P5.8). */
export const GRACE_DAYS = 3;

/**
 * Locked (P5.8): its trial is over, its paid period ended more than GRACE_DAYS
 * ago, or billing marked it locked. A locked workspace can only pay or export.
 * The database's workspace_locked() (migration 0019) is the same rule.
 */
export function isLockedOut(sub: SubDates, now = new Date()): boolean {
  if (sub.status === "locked") return true;
  if (sub.status === "trialing") return !!sub.trialEndsAt && sub.trialEndsAt < now;
  if (sub.status === "active" || sub.status === "grace") return !!sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() + GRACE_DAYS * DAY < now.getTime();
  return false;
}

/**
 * A seat on a paid Team covers its holder's personal workspace (Ali,
 * 2026-11-26): nobody pays twice. When the seat ends (they leave, are
 * removed, or the team stops paying) the personal workspace gets this many
 * days to choose its own plan before it locks.
 */
export const SEAT_ENDED_DAYS = 7;

/** A team's subscription that covers its members' personal workspaces now: paid, and not locked. */
export function coversSeats(sub: SubDates, now = new Date()): boolean {
  return (sub.status === "active" || sub.status === "grace") && !isLockedOut(sub, now);
}

/**
 * When a lapsed team stops shielding its members' personal workspaces: the
 * team locks GRACE_DAYS after its period ends, then SEAT_ENDED_DAYS more.
 * Null for a team that can't cover (trial, locked by billing). The database's
 * workspace_locked() (migration 0022) uses the same sum.
 */
export function seatShieldEnds(sub: SubDates): Date | null {
  if ((sub.status !== "active" && sub.status !== "grace") || !sub.currentPeriodEnd) return null;
  return new Date(sub.currentPeriodEnd.getTime() + (GRACE_DAYS + SEAT_ENDED_DAYS) * DAY);
}

/** What the app's banner needs: the standing, and the days left on a trial or paid period. */
export type StandingInfo = { standing: Standing; daysLeft: number | null };

export function standingInfo(sub: SubDates, now = new Date()): StandingInfo {
  // The banner says "locked" as soon as the workspace is, before any job marks it.
  if (isLockedOut(sub, now)) return { standing: "locked", daysLeft: null };
  const standing = standingOf(sub, now);
  const end = standing === "trial" ? sub.trialEndsAt : standing === "paid" ? sub.currentPeriodEnd : null;
  return { standing, daysLeft: end ? Math.ceil((end.getTime() - now.getTime()) / DAY) : null };
}

/**
 * Whether the app shows the banner, and how loud. Quiet while there's time;
 * "due" in a trial's or period's last 3 days; "late" once it's over.
 */
export function bannerTone({ standing, daysLeft }: StandingInfo): "due" | "late" | null {
  if (standing === "trial_ended" || standing === "expired" || standing === "grace" || standing === "locked") return "late";
  if ((standing === "trial" || standing === "paid") && daysLeft !== null && daysLeft <= 3) return "due";
  return null;
}
