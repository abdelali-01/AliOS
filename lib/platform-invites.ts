import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { adminAction, type AdminActor } from "./admin-audit";
import { applyOffer, describeOffer } from "./offers";
import { link } from "./auth-emails";
import { sendEmail } from "./email/send";
import { platformInviteEmail, waitlistInviteEmail } from "./email/templates";
import { founderWindow } from "./founder";
import { formatMoney } from "./format";
import { OpError } from "./ops/errors";
import { formatFullDay } from "./dates";
import { t } from "./i18n";

// Invitations to AliOS from the admin console (P7.10). An invite is an emailed
// link to /join/<token>, valid INVITE_DAYS, maybe carrying an offer. Opening it
// marks it opened and remembers it in a cookie (app/join/[token]/route.ts);
// signing up with the invited email, by password or Google, applies its offer
// and marks it joined (lib/signup-perks.ts). Only the token's SHA-256 is kept.

const { platformInvites, offers, users, waitlistEmails } = schema;
export const INVITE_DAYS = 14;
const DAY = 86_400_000;
const EMAIL = /^[^\s@,;"']+@[^\s@,;"']+\.[^\s@,;"']+$/;
const MAX_BATCH = 200;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Emails it couldn't invite, and why, so the console can say. */
export type InviteResult = { sent: string[]; hasAccount: string[]; invalid: string[] };

/**
 * Emails one invite. Someone on the waitlist gets its own email (the early
 * access pass); everyone else the plain invite.
 */
// scoped: the waitlist is the service's
async function deliver(email: string, token: string, offer: { kind: string; plan: string | null; value: number; months: number | null } | null, expiresAt: Date) {
  const date = formatFullDay(expiresAt.toISOString().slice(0, 10));
  const url = link(`/join/${token}`);
  const offerText = offer ? describeOffer(offer as Parameters<typeof describeOffer>[0]) : null;
  const [onList] = await (await db("system")).select({ email: waitlistEmails.email }).from(waitlistEmails).where(eq(waitlistEmails.email, email.toLowerCase()));
  if (!onList) return sendEmail(email, platformInviteEmail({ url, date, offer: offerText }));
  const fw = await founderWindow();
  const founder = new Date() < fw.endsAt ? { solo: formatMoney(fw.prices.solo ?? 0, "DZD"), pro: formatMoney(fw.prices.pro ?? 0, "DZD"), deadline: formatFullDay(fw.endsAt.toLocaleDateString("en-CA", { timeZone: "Africa/Algiers" })) } : null;
  await sendEmail(email, waitlistInviteEmail({ email, url, date, offer: offerText, founder }));
}

/**
 * Invites each email (logged as invite.send, one entry each), with an offer or
 * none. Skips emails that already have an account and ones that aren't emails.
 * A new invite replaces an earlier pending one for the same email.
 */
// scoped: platform invites are the service's, sent by platform admins
export async function sendInvites(actor: AdminActor & { id: string }, rawEmails: string[], offerId: string | null, now = new Date()): Promise<InviteResult> {
  const emails = [...new Set(rawEmails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (emails.length === 0) throw new OpError(t("admin.invites.errors.none"));
  if (emails.length > MAX_BATCH) throw new OpError(t("admin.invites.errors.tooMany", { n: MAX_BATCH }));
  const d = await db("system");
  let offer = null;
  if (offerId) {
    [offer] = await d.select().from(offers).where(eq(offers.id, offerId));
    if (!offer || offer.archivedAt) throw new OpError(t("admin.offers.errors.archived"));
  }
  const result: InviteResult = { sent: [], hasAccount: [], invalid: [] };
  const valid = emails.filter((e) => (EMAIL.test(e) ? true : (result.invalid.push(e), false)));
  const existing = valid.length ? await d.select({ email: users.email }).from(users).where(inArray(sql`lower(${users.email})`, valid)) : [];
  const taken = new Set(existing.map((u) => u.email.toLowerCase()));
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * DAY);
  for (const email of valid) {
    if (taken.has(email)) {
      result.hasAccount.push(email);
      continue;
    }
    const token = randomBytes(32).toString("base64url");
    await adminAction(actor, { action: "invite.send", reason: null, detail: { email, offerId } }, async (tx) => {
      await tx.update(platformInvites).set({ revokedAt: now }).where(and(eq(platformInvites.email, email), isNull(platformInvites.revokedAt), isNull(platformInvites.acceptedAt)));
      await tx.insert(platformInvites).values({ email, offerId, tokenHash: hash(token), sentBy: actor.id, sentAt: now, expiresAt });
    });
    await deliver(email, token, offer, expiresAt);
    result.sent.push(email);
  }
  return result;
}

/** Sends an invite again with a fresh link and a fresh INVITE_DAYS (logged as invite.resend). */
// scoped: platform invites are the service's
export async function resendInvite(actor: AdminActor & { id: string }, inviteId: string, now = new Date()) {
  const d = await db("system");
  const [row] = await d.select({ invite: platformInvites, offer: offers }).from(platformInvites).leftJoin(offers, eq(offers.id, platformInvites.offerId)).where(eq(platformInvites.id, inviteId));
  if (!row || row.invite.acceptedAt) throw new OpError(t("admin.invites.errors.closed"));
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * DAY);
  await adminAction(actor, { action: "invite.resend", detail: { email: row.invite.email } }, (tx) =>
    tx.update(platformInvites).set({ tokenHash: hash(token), sentAt: now, expiresAt, revokedAt: null }).where(eq(platformInvites.id, inviteId)),
  );
  await deliver(row.invite.email, token, row.offer, expiresAt);
}

/** Withdraws an invite: its link stops working (logged as invite.revoke). */
// scoped: platform invites are the service's
export async function revokeInvite(actor: AdminActor, inviteId: string, now = new Date()) {
  await adminAction(actor, { action: "invite.revoke", detail: { inviteId } }, async (tx) => {
    const [row] = await tx.update(platformInvites).set({ revokedAt: now }).where(and(eq(platformInvites.id, inviteId), isNull(platformInvites.revokedAt), isNull(platformInvites.acceptedAt))).returning({ email: platformInvites.email });
    if (!row) throw new OpError(t("admin.invites.errors.closed"));
  });
}

/** The live invite behind a link, or null: unknown, revoked, joined or expired. */
// scoped: found by the token's own hash (the credential)
export async function inviteByToken(token: string, now = new Date()) {
  if (!token || token.length < 20) return null;
  const d = await db("system");
  const [row] = await d
    .select()
    .from(platformInvites)
    .where(and(eq(platformInvites.tokenHash, hash(token)), isNull(platformInvites.revokedAt), isNull(platformInvites.acceptedAt), gt(platformInvites.expiresAt, now)));
  return row ?? null;
}

/** Marks an invite opened, the first time its link is followed. */
// scoped: one invite by its id, found through its token
export async function markOpened(inviteId: string, now = new Date()) {
  const d = await db("system");
  await d.update(platformInvites).set({ openedAt: now }).where(and(eq(platformInvites.id, inviteId), isNull(platformInvites.openedAt)));
}

/**
 * At sign-up: if this live invite was for this email, applies its offer to the
 * new workspace and marks it joined. Returns whether it did. Another email
 * gets nothing from it.
 */
// scoped: the service applies an invite to the new account's own workspace
export async function acceptPlatformInvite(token: string, user: { id: string; email: string }, workspaceId: string, now = new Date()) {
  const invite = await inviteByToken(token, now);
  if (!invite || invite.email !== user.email.toLowerCase()) return false;
  const d = await db("system");
  await d.transaction(async (tx) => {
    if (invite.offerId) {
      const [offer] = await tx.select().from(offers).where(eq(offers.id, invite.offerId));
      // An offer archived since the invite went out isn't applied; the invite still counts as joined.
      if (offer && !offer.archivedAt) await applyOffer(tx, workspaceId, offer, { source: "invite", userId: user.id }, now);
    }
    await tx.update(platformInvites).set({ acceptedUserId: user.id, acceptedAt: now }).where(eq(platformInvites.id, invite.id));
  });
  return true;
}

export type InviteState = "sent" | "opened" | "joined" | "expired" | "revoked";

/** Every invite, newest first, with its state and offer. */
// scoped: platform invites are the service's, read by platform admins
export async function listInvites(now = new Date()) {
  const d = await db("system");
  const rows = await d
    .select({ invite: platformInvites, offerName: offers.name, sender: users.email })
    .from(platformInvites)
    .leftJoin(offers, eq(offers.id, platformInvites.offerId))
    .leftJoin(users, eq(users.id, platformInvites.sentBy))
    .orderBy(desc(platformInvites.sentAt))
    .limit(500);
  return rows.map((r) => {
    const i = r.invite;
    const state: InviteState = i.acceptedAt ? "joined" : i.revokedAt ? "revoked" : i.expiresAt <= now ? "expired" : i.openedAt ? "opened" : "sent";
    return { ...r, state };
  });
}

/** Waitlist emails that have no account yet: the people an admin may want to invite. */
// scoped: the waitlist is the service's
export async function waitlistWithoutAccount() {
  const d = await db("system");
  const rows = await d
    .select({ email: waitlistEmails.email })
    .from(waitlistEmails)
    .where(sql`not exists (select 1 from ${users} u where lower(u.email) = ${waitlistEmails.email})`);
  return rows.map((r) => r.email);
}

/**
 * Invites waitlist emails that have no account and no live invite yet, up to
 * MAX_BATCH at a time, with an offer or none.
 */
// scoped: the waitlist and invites are the service's
export async function inviteWaitlist(actor: AdminActor & { id: string }, offerId: string | null, now = new Date()) {
  const d = await db("system");
  const live = await d.select({ email: platformInvites.email }).from(platformInvites).where(and(isNull(platformInvites.revokedAt), isNull(platformInvites.acceptedAt), gt(platformInvites.expiresAt, now)));
  const pending = new Set(live.map((r) => r.email));
  const todo = (await waitlistWithoutAccount()).filter((e) => !pending.has(e)).slice(0, MAX_BATCH);
  if (todo.length === 0) throw new OpError(t("admin.invites.errors.none"));
  return sendInvites(actor, todo, offerId, now);
}
