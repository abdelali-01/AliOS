import "server-only";
import { randomInt } from "node:crypto";
import { and, asc, count, desc, eq, gt, inArray, isNotNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema } from "./db";
import type { ReferralStatus } from "./db/schema";
import { extendPlanTime } from "./offers";
import { adminAction, requireReason, type AdminActor } from "./admin-audit";
import { OpError } from "./ops/errors";
import { t } from "./i18n";

// User referrals (P7.11; launch B4; free months since 2026-12-06). Everyone
// has a link, /r/<code>.
// - The new person gets referredBonusDays more trial days, announced by Oli
//   with the referrer's first name.
// - The new person's first payment adds free months to the referrer's own plan
//   at once: monthlyRewardMonths for a month, yearlyRewardMonths for a year
//   (1 and 3), so the reward never costs more than the friend paid. A trial
//   ends later, a paid plan renews later (lib/offers.ts extendPlanTime). Oli
//   announces it with the friend's first name.
// - A friend who looks like the referrer (same email, device or payer name) is
//   flagged instead: no months until an admin approves.
// The rules live in platform_settings under "referral".

const { referralCodes, referrals, platformSettings, users, workspaces, subscriptions, billingPayments, billingCheckouts, offers, offerRedemptions, adminAudit } = schema;
type Tx = Parameters<Parameters<Awaited<ReturnType<typeof db>>["transaction"]>[0]>[0];
const DAY = 86_400_000;

export type ReferralSettings = { referredBonusDays: number; monthlyRewardMonths: number; yearlyRewardMonths: number };
export const REFERRAL_DEFAULTS: ReferralSettings = { referredBonusDays: 7, monthlyRewardMonths: 1, yearlyRewardMonths: 3 };
const KEY = "referral";

const whole = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

/** The stored rules, with the defaults for anything missing (older rows carried offerId and rewardDays, then rewardPct and holdDays). */
export function parseReferralSettings(value: unknown): ReferralSettings {
  const v = (value ?? {}) as Record<string, unknown>;
  return {
    referredBonusDays: whole(v.referredBonusDays, 0, 60) ? (v.referredBonusDays as number) : REFERRAL_DEFAULTS.referredBonusDays,
    monthlyRewardMonths: whole(v.monthlyRewardMonths, 0, 24) ? (v.monthlyRewardMonths as number) : REFERRAL_DEFAULTS.monthlyRewardMonths,
    yearlyRewardMonths: whole(v.yearlyRewardMonths, 0, 24) ? (v.yearlyRewardMonths as number) : REFERRAL_DEFAULTS.yearlyRewardMonths,
  };
}

/**
 * The referral rules. Pass the transaction when inside one: the embedded
 * database has a single connection, so a second one would wait on the first forever.
 */
// scoped: the service's own settings
export async function referralSettings(tx?: Tx): Promise<ReferralSettings> {
  const d = tx ?? (await db("system"));
  const [row] = await d.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, KEY));
  return parseReferralSettings(row?.value);
}

/** Changes the referral rules (logged as referral.settings). */
export async function setReferralSettings(actor: AdminActor, next: ReferralSettings) {
  if (!whole(next.referredBonusDays, 0, 60)) throw new OpError(t("admin.referrals.errors.bonusDays"));
  if (!whole(next.monthlyRewardMonths, 0, 24) || !whole(next.yearlyRewardMonths, 0, 24)) throw new OpError(t("admin.referrals.errors.months"));
  const value = { referredBonusDays: next.referredBonusDays, monthlyRewardMonths: next.monthlyRewardMonths, yearlyRewardMonths: next.yearlyRewardMonths };
  await adminAction(actor, { action: "referral.settings", detail: { ...value } }, async (tx) => {
    await tx
      .insert(platformSettings)
      .values({ key: KEY, value })
      .onConflictDoUpdate({ target: platformSettings.key, set: { value, updatedAt: new Date() } });
  });
}

// No 0/O or 1/I: codes get read aloud and typed.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

/** This person's code, made the first time it's asked for. */
// scoped: one person's own referral code
export async function referralCodeFor(userId: string) {
  const d = await db();
  const [have] = await d.select({ code: referralCodes.code }).from(referralCodes).where(eq(referralCodes.userId, userId));
  if (have) return have.code;
  for (let i = 0; i < 5; i++) {
    const [made] = await d.insert(referralCodes).values({ userId, code: newCode() }).onConflictDoNothing().returning({ code: referralCodes.code });
    if (made) return made.code;
    const [raced] = await d.select({ code: referralCodes.code }).from(referralCodes).where(eq(referralCodes.userId, userId));
    if (raced) return raced.code;
  }
  throw new Error("Couldn't make a referral code.");
}

/** The archived offer "Referral: +N trial days", made the first time it's needed, so Oli can announce it (launch B3). */
// scoped: the service's own catalogue
async function bonusOffer(tx: Tx, days: number) {
  const name = `Referral: +${days} trial days`;
  const [have] = await tx.select().from(offers).where(and(eq(offers.name, name), eq(offers.kind, "trial_days"), isNotNull(offers.archivedAt)));
  if (have) return have;
  const [made] = await tx.insert(offers).values({ name, kind: "trial_days", value: days, archivedAt: new Date() }).returning();
  return made;
}

/** "Karim Benali" → "Karim". */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/**
 * At sign-up through /r/<code>: records the referral (once per new person,
 * never your own) and adds the bonus days to the new person's trial, labelled
 * with the referrer's first name. Returns whether it recorded one.
 */
// scoped: the service links a new account to its referrer and extends the new account's own trial
export async function recordReferral(code: string, newUser: { id: string }, workspaceId: string, now = new Date()) {
  const d = await db("system");
  const [owner] = await d.select({ userId: referralCodes.userId, name: users.name }).from(referralCodes).innerJoin(users, eq(users.id, referralCodes.userId)).where(eq(referralCodes.code, code.trim().toUpperCase()));
  if (!owner || owner.userId === newUser.id) return false;
  const rules = await referralSettings();
  return d.transaction(async (tx) => {
    const [row] = await tx.insert(referrals).values({ referrerId: owner.userId, referredUserId: newUser.id, createdAt: now }).onConflictDoNothing().returning({ id: referrals.id });
    if (!row) return false;
    if (rules.referredBonusDays > 0) {
      const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.userId, newUser.id)).for("update");
      if (sub?.status === "trialing") {
        const from = Math.max(sub.trialEndsAt?.getTime() ?? 0, now.getTime());
        await tx.update(subscriptions).set({ trialEndsAt: new Date(from + rules.referredBonusDays * DAY), updatedAt: now }).where(eq(subscriptions.userId, newUser.id));
        const offer = await bonusOffer(tx, rules.referredBonusDays);
        await tx.insert(offerRedemptions).values({ workspaceId, offerId: offer.id, source: "referral", sourceLabel: firstName(owner.name), appliedBy: newUser.id, appliedAt: now });
      }
    }
    return true;
  });
}

/** An email as one inbox sees it: Gmail ignores dots and +tags, everyone ignores +tags. */
export function sameInbox(email: string) {
  const [local, domain = ""] = email.trim().toLowerCase().split("@");
  const bare = local.split("+")[0];
  const gmail = domain === "gmail.com" || domain === "googlemail.com";
  return `${gmail ? bare.replace(/\./g, "") : bare}@${gmail ? "gmail.com" : domain}`;
}

/** Why a referral looks like someone referring themselves, or null. */
// scoped: the service compares two accounts of one referral
async function selfReferralSign(tx: Tx, referrerId: string, referredId: string) {
  const people = await tx.select({ id: users.id, email: users.email, fp: users.signupFingerprint }).from(users).where(inArray(users.id, [referrerId, referredId]));
  const a = people.find((p) => p.id === referrerId);
  const b = people.find((p) => p.id === referredId);
  if (!a || !b) return null;
  if (sameInbox(a.email) === sameInbox(b.email)) return "same-email";
  if (a.fp && a.fp === b.fp) return "same-device";
  const names = await tx.select({ userId: billingCheckouts.userId, name: billingCheckouts.payerName }).from(billingCheckouts).where(and(inArray(billingCheckouts.userId, [referrerId, referredId]), isNotNull(billingCheckouts.payerName)));
  const norm = (s: string | null) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const mine = new Set(names.filter((n) => n.userId === referrerId).map((n) => norm(n.name)).filter(Boolean));
  if (names.some((n) => n.userId === referredId && mine.has(norm(n.name)))) return "same-payer";
  return null;
}

/** The archived offer "Referral reward: +N months", made the first time it's needed, so Oli can announce it to the referrer. */
// scoped: the service's own catalogue
async function rewardOffer(tx: Tx, months: number) {
  const name = `Referral reward: +${months} ${months === 1 ? "month" : "months"}`;
  const [have] = await tx.select().from(offers).where(and(eq(offers.name, name), eq(offers.kind, "free_period"), isNotNull(offers.archivedAt)));
  if (have) return have;
  const [made] = await tx.insert(offers).values({ name, kind: "free_period", plan: null, value: months, archivedAt: new Date() }).returning();
  return made;
}

/**
 * Gives a referral's months: extends the referrer's plan, marks it rewarded and
 * queues Oli's announcement in the referrer's own workspace, labelled with the
 * friend's first name.
 */
// scoped: the service rewards one referrer, inside the caller's transaction
async function grant(tx: Tx, ref: { id: string; referrerId: string; referredUserId: string }, months: number, now: Date) {
  await extendPlanTime(tx, ref.referrerId, months, now);
  await tx.update(referrals).set({ status: "rewarded", rewardedAt: now, rewardMonths: months }).where(eq(referrals.id, ref.id));
  const [home] = await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.billedTo, ref.referrerId)).orderBy(asc(workspaces.createdAt)).limit(1);
  const [friend] = await tx.select({ name: users.name }).from(users).where(eq(users.id, ref.referredUserId));
  if (home) {
    const offer = await rewardOffer(tx, months);
    await tx.insert(offerRedemptions).values({ workspaceId: home.id, offerId: offer.id, source: "referral", sourceLabel: firstName(friend?.name ?? ""), appliedBy: null, appliedAt: now });
  }
}

/**
 * Called with every new ledger row (lib/payments.ts): the first payment by a
 * referred person (the first above 0 DZD) adds months to their referrer's plan, once: 1 for a month,
 * 3 for a year. Flagged instead when it looks like a self-referral. Logged as
 * referral.reward, by the service.
 */
// scoped: the service's ledger and the referrer's own plan
export async function rewardReferral(tx: Tx, payment: { id: string; userId: string | null; workspaceId: string | null; amount: number; period?: string | null }, now = new Date()) {
  let payer = payment.userId;
  if (!payer && payment.workspaceId) {
    const [ws] = await tx.select({ billedTo: workspaces.billedTo }).from(workspaces).where(eq(workspaces.id, payment.workspaceId));
    payer = ws?.billedTo ?? null;
  }
  // A comped payment (0 DZD) is no reason to give months: the first paid one is.
  if (!payer || payment.amount <= 0) return null;
  const [ref] = await tx.select().from(referrals).where(and(eq(referrals.referredUserId, payer), eq(referrals.status, "pending"))).for("update");
  if (!ref) return null;
  const [{ n }] = await tx.select({ n: count() }).from(billingPayments).where(and(eq(billingPayments.userId, payer), gt(billingPayments.amount, 0)));
  if (Number(n) !== 1) return null;
  const rules = await referralSettings(tx);
  const months = payment.period === "year" ? rules.yearlyRewardMonths : rules.monthlyRewardMonths;
  const flag = await selfReferralSign(tx, ref.referrerId, payer);
  if (flag) await tx.update(referrals).set({ status: "flagged", flagReason: flag, rewardMonths: months }).where(eq(referrals.id, ref.id));
  else if (months > 0) await grant(tx, ref, months, now);
  else await tx.update(referrals).set({ status: "rewarded", rewardedAt: now, rewardMonths: 0 }).where(eq(referrals.id, ref.id));
  await tx.insert(adminAudit).values({ actorId: null, actorEmail: "service", action: "referral.reward", targetType: "user", targetId: ref.referrerId, detail: { referredUserId: ref.referredUserId, months, flag } });
  return { referralId: ref.id, months, flagged: flag };
}

export type ReferralFriend = { firstName: string; status: ReferralStatus; months: number | null; joinedAt: Date };

/** What a person sees on Invite friends: each friend who joined, and the months earned. */
// scoped: one person's own referrals
export async function myReferrals(userId: string) {
  const d = await db("system");
  const rows = await d
    .select({ status: referrals.status, months: referrals.rewardMonths, joinedAt: referrals.createdAt, name: users.name })
    .from(referrals)
    .innerJoin(users, eq(users.id, referrals.referredUserId))
    .where(eq(referrals.referrerId, userId))
    .orderBy(desc(referrals.createdAt));
  const friends: ReferralFriend[] = rows.map((r) => ({ firstName: firstName(r.name), status: r.status, months: r.months, joinedAt: r.joinedAt }));
  const rewarded = friends.filter((f) => f.status === "rewarded");
  return {
    joined: friends.length,
    pending: friends.filter((f) => f.status === "pending" || f.status === "flagged").length,
    rewarded: rewarded.length,
    monthsEarned: rewarded.reduce((n, f) => n + (f.months ?? 0), 0),
    friends,
  };
}

/** Every referral, newest first, for the console. */
// scoped: platform admin list of referrals, account names only
export async function listReferrals() {
  const d = await db("system");
  const referred = alias(users, "referred");
  return d
    .select({ r: referrals, referrer: users.email, referred: referred.email, referredId: referred.id })
    .from(referrals)
    .innerJoin(users, eq(users.id, referrals.referrerId))
    .innerJoin(referred, eq(referred.id, referrals.referredUserId))
    .orderBy(desc(referrals.createdAt))
    .limit(500);
}

/** An admin settles a flagged referral: approve (the months are given now) or decline (void). Logged as referral.flag. */
export async function approveFlaggedReferral(actor: AdminActor, referralId: string, approve: boolean, reason: string, now = new Date()) {
  requireReason(reason);
  await adminAction(actor, { action: "referral.flag", reason, detail: { referralId, approve } }, async (tx) => {
    const [ref] = await tx.select().from(referrals).where(eq(referrals.id, referralId)).for("update");
    if (!ref || ref.status !== "flagged") throw new OpError(t("admin.referrals.errors.decided"));
    if (approve && (ref.rewardMonths ?? 0) > 0) await grant(tx, ref, ref.rewardMonths!, now);
    else await tx.update(referrals).set({ status: approve ? "rewarded" : "void", rewardedAt: approve ? now : null }).where(eq(referrals.id, ref.id));
  });
}
