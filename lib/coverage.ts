import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { cache } from "react";
import { db, schema } from "./db";
import type { Subscription } from "./db/schema";
import { coversSeats, SEAT_ENDED_DAYS, seatShieldEnds } from "./standing";

// A seat on a paid Team covers its holder (Ali, 2026-11-26). The owner and
// every invited member get their personal workspace with it, and pay nothing
// more. The seat's room is shared, not doubled: a covered personal workspace
// counts its open projects and files against the team's pool (3 GB a seat is
// 3 GB, wherever it's used). When the seat ends the personal workspace gets
// SEAT_ENDED_DAYS to choose its own plan, then locks like an ended trial.
// Plans belong to people (migration 0033): a team runs on the subscription of
// the person it's billed to (workspaces.billed_to), and "the team is paid"
// means that person's row is. The database's workspace_locked() applies the
// same rule.

const { workspaces, memberships, subscriptions } = schema;
const DAY = 86_400_000;

export type Seat = { teamId: string; teamName: string; role: string; joinedAt: Date; payerId: string | null; sub: Subscription };

/** The seat that covers a person now: a paid team, the one they own first, then the one they joined first. */
export function pickSeat<T extends Seat>(seats: T[], now = new Date()): T | null {
  const paying = seats.filter((s) => coversSeats(s.sub, now));
  paying.sort(
    (a, b) =>
      Number(b.role === "owner") - Number(a.role === "owner") || a.joinedAt.getTime() - b.joinedAt.getTime() || a.teamId.localeCompare(b.teamId),
  );
  return paying[0] ?? null;
}

/** Until when a lapsed team still keeps its members' personal workspaces open, if it does now. */
export function shieldUntil(seats: Seat[], now = new Date()): Date | null {
  let until: Date | null = null;
  for (const s of seats) {
    const end = seatShieldEnds(s.sub);
    if (end && end > now && (!until || end > until)) until = end;
  }
  return until;
}

/** The team seats these people hold, with the subscription each team is billed to. */
// scoped: the people's own team memberships and the subscription rows of those teams' payers, read for billing only
async function seatsOf(userIds: string[]): Promise<(Seat & { userId: string })[]> {
  if (!userIds.length) return [];
  const sys = await db("system");
  return sys
    .select({ userId: memberships.userId, teamId: workspaces.id, teamName: workspaces.name, role: memberships.role, joinedAt: memberships.createdAt, payerId: workspaces.billedTo, sub: subscriptions })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .innerJoin(subscriptions, eq(subscriptions.userId, workspaces.billedTo))
    .where(and(inArray(memberships.userId, userIds), eq(workspaces.kind, "team"), isNull(workspaces.deletedAt)));
}

export type WorkspaceInfo = { kind: "personal" | "team"; name: string; ownerId: string | null; payerId: string | null };

/** A workspace's kind, whose plan it runs on and, for a personal one, whose it is. */
// One answer per page render (React cache: a no-op outside rendering, so actions read fresh).
// scoped: one workspace's kind, payer and owner, for billing
export const workspaceInfo = cache(async (workspaceId: string): Promise<WorkspaceInfo> => {
  const sys = await db("system");
  const [ws] = await sys.select({ kind: workspaces.kind, name: workspaces.name, payerId: workspaces.billedTo }).from(workspaces).where(eq(workspaces.id, workspaceId));
  if (ws?.kind !== "personal") return { kind: "team", name: ws?.name ?? "", ownerId: null, payerId: ws?.payerId ?? null };
  const [owner] = await sys
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.role, "owner")));
  return { kind: "personal", name: ws.name, ownerId: owner?.userId ?? ws.payerId, payerId: ws.payerId };
});

/** One person's seats, shared by the parts of a page that ask (see workspaceInfo). */
const seatsOfPerson = cache((userId: string) => seatsOf([userId]));

/** The seat that covers this person's personal workspace now, if any. */
export async function coverOf(userId: string, now = new Date()): Promise<Seat | null> {
  return pickSeat(await seatsOfPerson(userId), now);
}

/** How a personal workspace stands with its owner's team seats: covered, in the days after a seat ended, or neither. */
export async function personalCover(userId: string, now = new Date()): Promise<{ seat: Seat | null; shield: Date | null }> {
  const seats = await seatsOfPerson(userId);
  const seat = pickSeat(seats, now);
  return { seat, shield: seat ? null : shieldUntil(seats, now) };
}

/** The personal workspaces of these people. */
// scoped: the people's own personal workspaces, for billing
async function personalWorkspaces(userIds: string[]): Promise<{ userId: string; workspaceId: string }[]> {
  if (!userIds.length) return [];
  const sys = await db("system");
  return sys
    .select({ userId: memberships.userId, workspaceId: workspaces.id })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(and(inArray(memberships.userId, userIds), eq(memberships.role, "owner"), eq(workspaces.kind, "personal")));
}

/** A paying team and the personal workspaces its seats cover: one pool of open projects and storage. */
async function teamPool(teamId: string, now: Date): Promise<string[]> {
  const sys = await db("system");
  // scoped: who holds a seat on this team, for its pool
  const members = await sys.select({ userId: memberships.userId }).from(memberships).where(eq(memberships.workspaceId, teamId));
  const seats = await seatsOf(members.map((m) => m.userId));
  const byUser = new Map<string, Seat[]>();
  for (const s of seats) byUser.set(s.userId, [...(byUser.get(s.userId) ?? []), s]);
  const covered = [...byUser].filter(([, mine]) => pickSeat(mine, now)?.teamId === teamId).map(([u]) => u);
  return [teamId, ...(await personalWorkspaces(covered)).map((p) => p.workspaceId)];
}

/**
 * The workspaces whose open projects and files count against this one's
 * limits: itself, or a paying team with the personal workspaces it covers.
 */
export async function poolOf(workspaceId: string, now = new Date()): Promise<string[]> {
  const info = await workspaceInfo(workspaceId);
  if (info.kind === "team") {
    if (!info.payerId) return [workspaceId];
    const [row] = await (await db("system")).select().from(subscriptions).where(eq(subscriptions.userId, info.payerId));
    return row && coversSeats(row, now) ? teamPool(workspaceId, now) : [workspaceId];
  }
  if (!info.ownerId) return [workspaceId];
  const seat = await coverOf(info.ownerId, now);
  return seat ? teamPool(seat.teamId, now) : [workspaceId];
}

/**
 * Runs a change to who holds which seat (leaving, being removed, a team
 * deleted). Anyone it leaves without a covering seat gets SEAT_ENDED_DAYS on
 * their own subscription to choose a plan; one who pays for themselves is
 * left as they are.
 */
export async function withSeatChange<T>(userIds: string[], change: () => Promise<T>, now = new Date()): Promise<T> {
  const before = new Set((await seatsOf(userIds)).filter((s) => coversSeats(s.sub, now)).map((s) => s.userId));
  const result = await change();
  if (!before.size) return result;
  const after = new Set((await seatsOf([...before])).filter((s) => coversSeats(s.sub, now)).map((s) => s.userId));
  const lost = [...before].filter((u) => !after.has(u));
  if (!lost.length) return result;
  const sys = await db("system");
  const ends = new Date(now.getTime() + SEAT_ENDED_DAYS * DAY);
  // scoped: the subscriptions of the people who just lost their seat, after the change above
  const rows = await sys.select().from(subscriptions).where(inArray(subscriptions.userId, lost));
  for (const sub of rows) {
    // Paid for on its own: nothing to do.
    if (sub.status === "active" && (!sub.currentPeriodEnd || sub.currentPeriodEnd > now)) continue;
    const keep = sub.status === "trialing" && sub.trialEndsAt && sub.trialEndsAt > ends;
    await sys
      .update(subscriptions)
      .set({ status: "trialing", trialEndsAt: keep ? sub.trialEndsAt : ends, updatedAt: now })
      .where(eq(subscriptions.userId, sub.userId));
  }
  return result;
}
