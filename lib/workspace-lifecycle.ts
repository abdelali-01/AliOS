import "server-only";
import { and, eq, gte, isNotNull, isNull, lt } from "drizzle-orm";
import { db, schema } from "./db";
import { OpError } from "./ops/errors";
import { billingMode, MAX_SEATS } from "./billing";
import { isPeriod, PLANS, type Period } from "./plans";
import { WORKSPACE_COLORS } from "./team";
import { withSeatChange } from "./coverage";
import { t } from "./i18n";

// A team workspace's life (Ali, 2026-11-25):
// - Plans belong to people (migration 0033). Creating a team workspace is
//   buying Team, paid from the start: at least 2 seats (3 000 DA a month).
//   That one plan covers its buyer's personal workspace and the team, which is
//   billed to them. A Team plan includes one team workspace: being a member of
//   other people's teams is free, owning a second team isn't offered.
// - Its owner can delete it: it leaves everyone's lists at once (membershipOf
//   and listMyWorkspaces skip it), can be restored for 30 days, then is erased
//   with everything in it, files included (the cron job).
// - A personal workspace is never deleted, except with the account.

const { workspaces, memberships, subscriptions, adminAudit, attachments } = schema;

export const RESTORE_DAYS = 30;
const DAY = 86_400_000;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/** The live team billed to this person, if they have one: a Team plan includes one. */
// scoped: the person's own billed workspaces, by their id
export async function ownTeamOf(userId: string, tx?: Pick<Awaited<ReturnType<typeof db>>, "select">) {
  const d = tx ?? (await db("system"));
  const [row] = await d
    .select({ id: workspaces.id, name: workspaces.name })
    .from(workspaces)
    .where(and(eq(workspaces.billedTo, userId), eq(workspaces.kind, "team"), isNull(workspaces.deletedAt)));
  return row ?? null;
}

/**
 * A new team workspace on Team, paid: the name, its colour, the seats and the
 * period. The buyer's own subscription moves to Team, which then covers their
 * personal workspace too. Until online payment it needs BILLING_MODE=free,
 * like every plan change.
 */
// scoped: creates a workspace and its owner membership, then the buyer's own subscription
export async function createPaidTeamWorkspace(
  user: { id: string; email: string },
  input: { name: unknown; color: unknown; seats: unknown; period: unknown },
  now = new Date(),
): Promise<string> {
  if (billingMode() !== "free") throw new OpError(t("billing.paySoon"));
  const name = String(input.name ?? "").trim().slice(0, 60);
  if (!name) throw new OpError(t("team.nameRequired"));
  const color = (WORKSPACE_COLORS as readonly string[]).includes(String(input.color)) ? String(input.color) : WORKSPACE_COLORS[0];
  const seats = Number(input.seats);
  if (!Number.isInteger(seats) || seats > MAX_SEATS || seats < 1) throw new OpError(t("billing.seatsInvalid", { max: MAX_SEATS }));
  if (seats < PLANS.team.minSeats) throw new OpError(t("billing.seatsMin", { plan: PLANS.team.name, n: PLANS.team.minSeats }));
  const period: Period = isPeriod(input.period) ? input.period : "month";

  const sys = await db("system");
  return sys.transaction(async (tx) => {
    if (await ownTeamOf(user.id, tx)) throw new OpError(t("billing.oneTeam"));
    const [before] = await tx.select({ plan: subscriptions.plan }).from(subscriptions).where(eq(subscriptions.userId, user.id)).for("update");
    const [ws] = await tx.insert(workspaces).values({ name, kind: "team", color, createdBy: user.id, billedTo: user.id }).returning({ id: workspaces.id });
    await tx.insert(memberships).values({ workspaceId: ws.id, userId: user.id, role: "owner" });
    // Their plan becomes Team, paid from today; it covers Personal and the team.
    await tx
      .update(subscriptions)
      .set({ plan: "team", period, seats, status: "active", trialEndsAt: null, currentPeriodEnd: new Date(now.getTime() + (period === "year" ? YEAR : MONTH)), updatedAt: now })
      .where(eq(subscriptions.userId, user.id));
    await tx.insert(adminAudit).values({
      actorId: user.id,
      actorEmail: user.email,
      action: "plan.switch",
      targetType: "user",
      targetId: user.id,
      detail: { from: before?.plan ?? null, to: "team", period, seats, created: true, workspaceId: ws.id, name, mode: "free" },
    });
    return ws.id;
  });
}

/** Whether this person owns this workspace, and what it is. */
// scoped: one workspace and the person's own membership in it
async function ownedWorkspace(userId: string, workspaceId: string) {
  const [row] = await (await db("system"))
    .select({ id: workspaces.id, name: workspaces.name, kind: workspaces.kind, deletedAt: workspaces.deletedAt, role: memberships.role })
    .from(workspaces)
    .innerJoin(memberships, and(eq(memberships.workspaceId, workspaces.id), eq(memberships.userId, userId)))
    .where(eq(workspaces.id, workspaceId));
  return row ?? null;
}

/**
 * Deletes a team workspace: its owner only, typing its name to confirm. It
 * leaves every member's list at once and stops billing; restorable for 30 days.
 */
// scoped: the owner's own workspace, checked above the write
export async function deleteWorkspace(user: { id: string; email: string }, workspaceId: string, typedName: string, now = new Date()) {
  const ws = await ownedWorkspace(user.id, workspaceId);
  if (!ws || ws.deletedAt) throw new OpError(t("lifecycle.notFound"));
  if (ws.kind !== "team") throw new OpError(t("lifecycle.personalStays"));
  if (ws.role !== "owner") throw new OpError(t("lifecycle.ownerOnly"));
  if (typedName.trim().toLowerCase() !== ws.name.trim().toLowerCase()) throw new OpError(t("lifecycle.nameMismatch", { name: ws.name }));
  const sys = await db("system");
  // Every seat on it ends: its members' personal workspaces get days to choose a plan (lib/coverage.ts).
  const members = await sys.select({ userId: memberships.userId }).from(memberships).where(eq(memberships.workspaceId, workspaceId));
  await withSeatChange(members.map((m) => m.userId), () =>
    sys.transaction(async (tx) => {
      await tx.update(workspaces).set({ deletedAt: now, deletedBy: user.id }).where(eq(workspaces.id, workspaceId));
      await tx.insert(adminAudit).values({ actorId: user.id, actorEmail: user.email, action: "workspace.delete", targetType: "workspace", targetId: workspaceId, detail: { name: ws.name } });
    }),
  now);
}

/** Brings a deleted workspace back, within 30 days, for its owner. Its plan picks up where it was. */
// scoped: the owner's own workspace, checked above the write
export async function restoreWorkspace(user: { id: string; email: string }, workspaceId: string, now = new Date()) {
  const ws = await ownedWorkspace(user.id, workspaceId);
  if (!ws || !ws.deletedAt || ws.role !== "owner") throw new OpError(t("lifecycle.notFound"));
  if (ws.deletedAt.getTime() < now.getTime() - RESTORE_DAYS * DAY) throw new OpError(t("lifecycle.tooLate"));
  const sys = await db("system");
  // One team per Team plan: a second one can't come back alongside the first.
  if (ws.kind === "team" && (await ownTeamOf(user.id))) throw new OpError(t("billing.oneTeam"));
  await sys.transaction(async (tx) => {
    await tx.update(workspaces).set({ deletedAt: null, deletedBy: null }).where(eq(workspaces.id, workspaceId));
    await tx.insert(adminAudit).values({ actorId: user.id, actorEmail: user.email, action: "workspace.restore", targetType: "workspace", targetId: workspaceId, detail: { name: ws.name } });
  });
}

/** The team workspaces this person deleted that can still be restored, newest first. */
// scoped: the person's own memberships
export async function listDeletedWorkspaces(userId: string, now = new Date()) {
  const rows = await (await db("system"))
    .select({ id: workspaces.id, name: workspaces.name, color: workspaces.color, deletedAt: workspaces.deletedAt })
    .from(workspaces)
    .innerJoin(memberships, and(eq(memberships.workspaceId, workspaces.id), eq(memberships.userId, userId), eq(memberships.role, "owner")))
    .where(and(isNotNull(workspaces.deletedAt), gte(workspaces.deletedAt, new Date(now.getTime() - RESTORE_DAYS * DAY))));
  return rows
    .map((r) => ({ ...r, deletedAt: r.deletedAt!, daysLeft: Math.max(0, Math.ceil((r.deletedAt!.getTime() + RESTORE_DAYS * DAY - now.getTime()) / DAY)) }))
    .sort((a, b) => b.deletedAt.getTime() - a.deletedAt.getTime());
}

/**
 * Erases workspaces deleted more than 30 days ago: their files from the bucket,
 * then the workspace, which takes every record with it. The admin log and the
 * payments ledger keep their rows. Run by the cron job.
 */
// scoped: clean-up job across all workspaces (cron), by design
export async function purgeDeletedWorkspaces(now = new Date()) {
  const sys = await db("system");
  const due = await sys.select({ id: workspaces.id }).from(workspaces).where(and(isNotNull(workspaces.deletedAt), lt(workspaces.deletedAt, new Date(now.getTime() - RESTORE_DAYS * DAY))));
  if (!due.length) return 0;
  const { deleteFiles } = await import("./storage");
  for (const { id } of due) {
    // Only AliOS storage is emptied: a bucket of the workspace's own is theirs, and keeps its copies.
    // scoped: the files of a workspace being erased
    const files = await sys.select({ workspaceId: attachments.workspaceId, location: attachments.location, key: attachments.key, thumbKey: attachments.thumbKey }).from(attachments).where(and(eq(attachments.workspaceId, id), eq(attachments.location, "managed")));
    await deleteFiles(files);
    // scoped: erasing a workspace deleted over 30 days ago; its records go with it (foreign keys cascade)
    await sys.delete(workspaces).where(eq(workspaces.id, id));
  }
  return due.length;
}
