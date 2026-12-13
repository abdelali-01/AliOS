import "server-only";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import { adminAction, type AdminActor } from "./admin-audit";
import { CODE, normalizeCode } from "./promo";
import { userIdByEmail } from "./platform-admin";
import { OpError } from "./ops/errors";
import { t } from "./i18n";

// People's own promo codes (2026-12-06). An admin gives someone commission
// access with a total percentage (Admin → Commissions). They make up to 5 codes
// and split that total, per code, between the customer's discount and their
// own commission. Each code carries its own archived percent_off offer whose
// value is the discount, so it is redeemed and paid like any promo code
// (lib/promo.ts, lib/payments.ts): once per workspace, on one payment.
// - The split locks once the code is used.
// - Lowering the total keeps each discount and shrinks the commission to fit;
//   a discount above the new total is cut to it (capSplit).
// - Taking access away pauses the codes; codes already entered still pay.

const { commissionAccess, promoCodes, offers, users } = schema;
type Tx = Parameters<Parameters<Awaited<ReturnType<typeof db>>["transaction"]>[0]>[0];
type Reader = Awaited<ReturnType<typeof db>> | Tx;

export const MAX_CODES = 5;
const RESERVED = new Set(["ALIOS", "ADMIN", "FOUNDER", "FREE", "TEST"]);

export type Split = { discount: number; commission: number };

/** A code's split under a new total: the discount stays (capped at the total), the commission takes what's left. */
export function capSplit(split: Split, total: number): Split {
  const discount = Math.min(split.discount, total, 99);
  return { discount, commission: Math.max(0, Math.min(split.commission, total - discount)) };
}

const wholeIn = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
/** The most a code can take off: never 100%, or nothing would be left to pay and the code would wait for ever. */
const maxDiscount = (total: number) => Math.min(total, 99);

/** Live access of one person, or null. */
// scoped: account-level access, keyed to the person
async function liveAccess(d: Reader, userId: string, lock = false) {
  const q = d.select().from(commissionAccess).where(and(eq(commissionAccess.userId, userId), isNull(commissionAccess.revokedAt)));
  // Locked inside a change, so a new code, a split and a total change happen one after the other.
  const [row] = lock ? await q.for("update") : await q;
  return row ?? null;
}

/** The person's total and whether Oli celebrated it yet, or null without live access. */
// scoped: account-level access, keyed to the person
export async function commissionAccessFor(userId: string) {
  const row = await liveAccess(await db("system"), userId);
  return row ? { totalPct: row.totalPct, celebratedAt: row.celebratedAt } : null;
}

/** Oli celebrated the access with them (components/buddy/scene): once per grant. */
// scoped: account-level access, the person's own row
export async function markCommissionCelebrated(userId: string, now = new Date()) {
  const d = await db("system");
  await d.update(commissionAccess).set({ celebratedAt: now }).where(and(eq(commissionAccess.userId, userId), isNull(commissionAccess.revokedAt), isNull(commissionAccess.celebratedAt)));
}

/** One person's own codes with their split, read from each code's offer. */
// scoped: reads only codes this person owns
async function ownCodes(d: Reader, userId: string) {
  return d
    .select({ promo: promoCodes, offerId: offers.id, discount: offers.value })
    .from(promoCodes)
    .innerJoin(offers, eq(offers.id, promoCodes.offerId))
    .where(and(eq(promoCodes.affiliateId, userId), eq(promoCodes.selfServe, true)))
    .orderBy(desc(promoCodes.createdAt));
}

/** Fits every code of the person under a total. */
async function applyTotal(tx: Tx, userId: string, total: number) {
  for (const c of await ownCodes(tx, userId)) {
    const next = capSplit({ discount: c.discount, commission: c.promo.commissionPct }, total);
    if (next.discount !== c.discount) await tx.update(offers).set({ value: next.discount }).where(eq(offers.id, c.offerId));
    if (next.commission !== c.promo.commissionPct) await tx.update(promoCodes).set({ commissionPct: next.commission }).where(eq(promoCodes.id, c.promo.id));
  }
}

/** Gives someone commission access with a total % (logged as commission.grant). Granting again sets a new total. */
export async function grantCommissionAccess(actor: AdminActor & { id: string | null }, email: string, totalPct: number) {
  if (!wholeIn(totalPct, 1, 100)) throw new OpError(t("admin.commissions.errors.total"));
  const userId = await userIdByEmail(email);
  if (!userId) throw new OpError(t("admin.promos.errors.affiliateEmail"));
  // scoped: the account's own blocked flag
  const [who] = await (await db("system")).select({ blockedAt: users.blockedAt }).from(users).where(eq(users.id, userId));
  if (who?.blockedAt) throw new OpError(t("admin.promos.errors.affiliateUnknown"));
  await adminAction(actor, { action: "commission.grant", targetType: "user", targetId: userId, detail: { totalPct } }, async (tx) => {
    await tx
      .insert(commissionAccess)
      .values({ userId, totalPct, grantedBy: actor.id })
      .onConflictDoUpdate({ target: commissionAccess.userId, set: { totalPct, grantedBy: actor.id, grantedAt: new Date(), revokedAt: null, celebratedAt: null } });
    await applyTotal(tx, userId, totalPct);
  });
  return userId;
}

/** What a new total would do to each of the person's codes, so the admin sees it before saving. */
// scoped: reads only codes this person owns
export async function previewCommissionTotal(userId: string, totalPct: number) {
  return (await ownCodes(await db("system"), userId)).map((c) => {
    const before = { discount: c.discount, commission: c.promo.commissionPct };
    return { code: c.promo.code, before, after: capSplit(before, totalPct) };
  });
}

/** Changes someone's total and fits their codes under it (logged as commission.total). */
export async function setCommissionTotal(actor: AdminActor, userId: string, totalPct: number) {
  if (!wholeIn(totalPct, 1, 100)) throw new OpError(t("admin.commissions.errors.total"));
  await adminAction(actor, { action: "commission.total", targetType: "user", targetId: userId, detail: { totalPct } }, async (tx) => {
    const [row] = await tx.update(commissionAccess).set({ totalPct }).where(and(eq(commissionAccess.userId, userId), isNull(commissionAccess.revokedAt))).returning({ id: commissionAccess.id });
    if (!row) throw new OpError(t("admin.commissions.errors.noAccess"));
    await applyTotal(tx, userId, totalPct);
  });
}

/** Takes access away and pauses their codes (logged as commission.revoke). Codes already entered still pay. */
export async function revokeCommissionAccess(actor: AdminActor, userId: string) {
  await adminAction(actor, { action: "commission.revoke", targetType: "user", targetId: userId }, async (tx) => {
    const now = new Date();
    const [row] = await tx.update(commissionAccess).set({ revokedAt: now }).where(and(eq(commissionAccess.userId, userId), isNull(commissionAccess.revokedAt))).returning({ id: commissionAccess.id });
    if (!row) throw new OpError(t("admin.commissions.errors.noAccess"));
    await tx.update(promoCodes).set({ pausedAt: now }).where(and(eq(promoCodes.affiliateId, userId), eq(promoCodes.selfServe, true), isNull(promoCodes.pausedAt)));
  });
}

export type CodeCheck = { ok: true; code: string } | { ok: false; reason: "format" | "taken" | "reserved" };

/** Whether a code can be made, as it's typed. */
// scoped: looks a promo code up by its own text
export async function checkCodeAvailable(raw: string, d?: Reader): Promise<CodeCheck> {
  const code = normalizeCode(raw);
  if (!CODE.test(code)) return { ok: false, reason: "format" };
  if (RESERVED.has(code)) return { ok: false, reason: "reserved" };
  const [taken] = await (d ?? (await db("system"))).select({ id: promoCodes.id }).from(promoCodes).where(eq(promoCodes.code, code));
  return taken ? { ok: false, reason: "taken" } : { ok: true, code };
}

/** Makes one of the person's own codes: the discount is theirs to pick, the commission is the rest of their total. */
// scoped: the person creates a code they own, from their own access
export async function createCreatorCode(userId: string, input: { code: string; discountPct: number }) {
  const d = await db("system");
  return d.transaction(async (tx) => {
    const access = await liveAccess(tx, userId, true);
    if (!access) throw new OpError(t("commissions.codeErrors.access"));
    if (!wholeIn(input.discountPct, 0, maxDiscount(access.totalPct))) throw new OpError(t("commissions.codeErrors.discount", { total: maxDiscount(access.totalPct) }));
    const [{ n }] = await tx.select({ n: count() }).from(promoCodes).where(and(eq(promoCodes.affiliateId, userId), eq(promoCodes.selfServe, true)));
    if (n >= MAX_CODES) throw new OpError(t("commissions.codeErrors.max"));
    const check = await checkCodeAvailable(input.code, tx);
    if (!check.ok) throw new OpError(t(`commissions.codeErrors.${check.reason}`));
    const now = new Date();
    const [offer] = await tx
      .insert(offers)
      .values({ name: `Code ${check.code}`, kind: "percent_off", plan: null, value: input.discountPct, months: null, createdBy: userId, archivedAt: now })
      .returning();
    // Someone may take the same code between the check and here: say so, and the transaction drops the offer too.
    const [row] = await tx
      .insert(promoCodes)
      .values({ code: check.code, offerId: offer.id, affiliateId: userId, commissionPct: access.totalPct - input.discountPct, selfServe: true, createdBy: userId })
      .onConflictDoNothing({ target: promoCodes.code })
      .returning();
    if (!row) throw new OpError(t("commissions.codeErrors.taken"));
    return row;
  });
}

/** One of the person's own codes, locked for change; refused for anyone else's. */
async function ownCode(tx: Tx, userId: string, codeId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(codeId)) throw new OpError(t("commissions.codeErrors.unknown"));
  const [row] = await tx
    .select({ promo: promoCodes })
    .from(promoCodes)
    .where(and(eq(promoCodes.id, codeId), eq(promoCodes.affiliateId, userId), eq(promoCodes.selfServe, true)))
    .for("update");
  if (!row) throw new OpError(t("commissions.codeErrors.unknown"));
  return row.promo;
}

/** Changes a code's split, until its first use. */
// scoped: the person changes a code they own
export async function setCreatorCodeSplit(userId: string, codeId: string, discountPct: number) {
  const d = await db("system");
  await d.transaction(async (tx) => {
    const promo = await ownCode(tx, userId, codeId);
    const access = await liveAccess(tx, userId, true);
    if (!access) throw new OpError(t("commissions.codeErrors.access"));
    if (promo.uses > 0) throw new OpError(t("commissions.codeErrors.locked"));
    if (!wholeIn(discountPct, 0, maxDiscount(access.totalPct))) throw new OpError(t("commissions.codeErrors.discount", { total: maxDiscount(access.totalPct) }));
    await tx.update(offers).set({ value: discountPct }).where(eq(offers.id, promo.offerId));
    await tx.update(promoCodes).set({ commissionPct: access.totalPct - discountPct }).where(eq(promoCodes.id, promo.id));
  });
}

/** Pauses or resumes one of the person's own codes; resuming needs live access. */
// scoped: the person changes a code they own
export async function setCreatorCodePaused(userId: string, codeId: string, paused: boolean) {
  const d = await db("system");
  await d.transaction(async (tx) => {
    const promo = await ownCode(tx, userId, codeId);
    if (!paused && !(await liveAccess(tx, userId))) throw new OpError(t("commissions.codeErrors.access"));
    if (!paused && promo.disabledAt) throw new OpError(t("commissions.codeErrors.turnedOff"));
    await tx.update(promoCodes).set({ pausedAt: paused ? new Date() : null }).where(eq(promoCodes.id, promo.id));
  });
}

/** The person's own codes, newest first. */
// scoped: reads only codes this person owns
export async function myCreatorCodes(userId: string) {
  return (await ownCodes(await db("system"), userId)).map(({ promo, discount }) => ({
    id: promo.id,
    code: promo.code,
    discountPct: discount,
    commissionPct: promo.commissionPct,
    uses: promo.uses,
    paused: Boolean(promo.pausedAt) || Boolean(promo.disabledAt),
    locked: promo.uses > 0,
    createdAt: promo.createdAt,
  }));
}

/** Everyone with commission access (live first), for Admin → Commissions. */
// scoped: platform admins read account-level access
export async function listCommissionAccess() {
  const d = await db("system");
  const rows = await d
    .select({ access: commissionAccess, email: users.email, name: users.name })
    .from(commissionAccess)
    .innerJoin(users, eq(users.id, commissionAccess.userId))
    .orderBy(desc(commissionAccess.grantedAt));
  const codes = await d
    .select({ userId: promoCodes.affiliateId, code: promoCodes.code, commission: promoCodes.commissionPct, discount: offers.value, uses: promoCodes.uses, pausedAt: promoCodes.pausedAt, disabledAt: promoCodes.disabledAt })
    .from(promoCodes)
    .innerJoin(offers, eq(offers.id, promoCodes.offerId))
    .where(eq(promoCodes.selfServe, true))
    .orderBy(promoCodes.code);
  const byUser = new Map<string, { code: string; discount: number; commission: number; uses: number; paused: boolean }[]>();
  for (const c of codes) {
    if (!c.userId) continue;
    byUser.set(c.userId, [...(byUser.get(c.userId) ?? []), { code: c.code, discount: c.discount, commission: c.commission, uses: c.uses, paused: Boolean(c.pausedAt || c.disabledAt) }]);
  }
  return rows
    .map((r) => ({ userId: r.access.userId, email: r.email, name: r.name, totalPct: r.access.totalPct, grantedAt: r.access.grantedAt, revokedAt: r.access.revokedAt, codes: byUser.get(r.access.userId) ?? [] }))
    .sort((a, b) => Number(Boolean(a.revokedAt)) - Number(Boolean(b.revokedAt)));
}
