import "server-only";
import { and, desc, eq, gt, inArray, lt } from "drizzle-orm";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db, schema } from "./db";
import type { TenantScope } from "./scope";
import type { BillingCheckout, CheckoutMethod, CheckoutStatus } from "./db/schema";
import { billingMode, checkPlanChange } from "./billing";
import { PLANS, priceFor, type Period, type PlanId } from "./plans";
import { offerPrice, type OfferTerms } from "./offer-price";
import { founderMonthly, type FounderWindow } from "./founder-rules";
import { pendingPromo } from "./promo";
import { founderWindow } from "./founder";
import { applyPayment } from "./payments";
import { adminAction, requireReason, type AdminActor } from "./admin-audit";
import { createInvoice, invoiceState, slickpayConfig, SlickpayError } from "./slickpay";
import { serviceStore, type ObjectStore } from "./storage";
import { buddyNameFor, sendEmail } from "./email/send";
import { paymentApprovedEmail, paymentRejectedEmail } from "./email/templates";
import { formatFullDay } from "./dates";
import { link } from "./auth-emails";
import { formatMoney } from "./format";
import { OpError } from "./ops/errors";
import { t } from "./i18n";

// Paying for a plan (P5.4). Someone picks a plan on Settings → Plan and billing
// and pays one of two ways:
// - by card (CIB, Edahabia) on SATIM's page through SlickPay: when they come back,
//   when SlickPay's webhook arrives, or when the cron job asks, we read the
//   invoice from SlickPay and, once it's paid, the plan is applied;
// - by hand (BaridiMob or a CCP transfer): they send the amount, upload the
//   receipt, and a platform admin approves it (or rejects it, with a reason,
//   and they upload again).
// Either way the amount is worked out here, on the server, and a paid checkout
// becomes one ledger row through applyPayment (lib/payments.ts), exactly once.

const { billingCheckouts, users, platformSettings } = schema;
type Tx = Parameters<Parameters<Awaited<ReturnType<typeof db>>["transaction"]>[0]>[0];

const HOUR = 3_600_000;
/** A card checkout nobody finished is given up after a day. */
const CARD_TTL = 24 * HOUR;
/** A manual checkout with no receipt is given up after a week. */
const MANUAL_TTL = 7 * 24 * HOUR;
/** The cron job leaves a fresh card checkout alone: the person is probably still on SATIM's page. */
const CARD_SETTLE = 10 * 60_000;

export const RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"] as const;
export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf" };

/** Still open: being paid, or waiting on us. */
const OPEN: CheckoutStatus[] = ["pending", "submitted", "rejected"];

// ——— Amounts and references ———

/**
 * What a checkout costs: the list price for the plan, period and seats, or the
 * offer's locked monthly price on that plan, or the founder price (launch B2),
 * whichever is lowest (a year is 10 of its months, like the list price), less a
 * discount that's still running (lib/offer-price.ts).
 */
export function checkoutAmount(plan: PlanId, period: Period, seats: number, sub: OfferTerms & { founderAt?: Date | null; currentPeriodEnd?: Date | null }, now = new Date(), founder: FounderWindow | null = null) {
  const months = period === "year" ? 10 : 1;
  const listMonthly = priceFor(plan, "month", seats);
  const founderPrice = founder && !PLANS[plan].perSeat ? founderMonthly(plan, sub, founder, now) : null;
  const monthly = offerPrice(listMonthly, sub, now, { plan, founder: founderPrice });
  // No offer: exactly the list price for the period.
  if (monthly === listMonthly) return priceFor(plan, period, seats);
  return monthly * months;
}

// No 0/O or 1/I: references get read aloud and typed into BaridiMob.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** AL-261129-7KQ4: the day, then four characters. */
export function newRef(now = new Date()) {
  const day = now.toISOString().slice(2, 10).replace(/-/g, "");
  const tail = Array.from(randomBytes(4), (b) => ALPHABET[b % ALPHABET.length]).join("");
  return `AL-${day}-${tail}`;
}
const REF = /^AL-\d{6}-[A-Z0-9]{4}$/;
export const isRef = (v: unknown): v is string => typeof v === "string" && REF.test(v);

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
function sameSecret(given: string, hash: string | null) {
  if (!hash) return false;
  const a = Buffer.from(sha(given), "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

// ——— The manual payment details, set in the admin console ———

export type ManualPaymentSettings = { ccp: string; ccpKey: string; rip: string; holder: string; whatsapp: string };
const MANUAL_KEY = "manual_payment";
const EMPTY: ManualPaymentSettings = { ccp: "", ccpKey: "", rip: "", holder: "", whatsapp: "" };

/** Where people send a manual payment, and the WhatsApp number that answers questions. */
// scoped: the service's own settings
export async function manualPaymentSettings(): Promise<ManualPaymentSettings> {
  const d = await db("system");
  const [row] = await d.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, MANUAL_KEY));
  return { ...EMPTY, ...(row?.value as Partial<ManualPaymentSettings> | undefined) };
}

/** Manual payment can be offered: there is an account to pay into. */
export const manualReady = (s: ManualPaymentSettings) => !!(s.ccp && s.ccpKey && s.holder);

const digits = (v: string) => v.replace(/[\s.-]/g, "");
/** Changes the manual payment details (logged as payment.settings). */
export async function setManualPaymentSettings(actor: AdminActor, input: ManualPaymentSettings) {
  const next: ManualPaymentSettings = {
    ccp: digits(input.ccp).slice(0, 20),
    ccpKey: digits(input.ccpKey).slice(0, 4),
    rip: digits(input.rip).slice(0, 30),
    holder: input.holder.trim().slice(0, 120),
    whatsapp: input.whatsapp.replace(/[^\d]/g, "").slice(0, 15),
  };
  if (next.ccp && !/^\d{4,20}$/.test(next.ccp)) throw new OpError(t("checkout.settings.errors.ccp"));
  if (next.ccpKey && !/^\d{2}$/.test(next.ccpKey)) throw new OpError(t("checkout.settings.errors.key"));
  if (next.rip && !/^\d{20}$/.test(next.rip)) throw new OpError(t("checkout.settings.errors.rip"));
  if (next.whatsapp && !/^\d{8,15}$/.test(next.whatsapp)) throw new OpError(t("checkout.settings.errors.whatsapp"));
  await adminAction(actor, { action: "payment.settings", detail: { ...next } }, (tx) =>
    tx
      .insert(platformSettings)
      .values({ key: MANUAL_KEY, value: next })
      .onConflictDoUpdate({ target: platformSettings.key, set: { value: next, updatedAt: new Date() } }),
  );
}

/** wa.me link with a short prefilled message: the reference, plan and amount, nothing personal. */
export function whatsappLink(number: string, c: Pick<BillingCheckout, "ref" | "plan" | "period" | "amount"> | null) {
  if (!number) return null;
  const text = c ? t("checkout.whatsappText", { ref: c.ref, plan: planName(c.plan), period: t(c.period === "year" ? "checkout.yearly" : "checkout.monthly"), amount: formatMoney(c.amount, "DZD") }) : t("checkout.whatsappHello");
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

/**
 * What a manual payment needs on screen: where to send it, the payer's details
 * to fill in (name and phone, as on mystore's order form), and the WhatsApp help
 * link. `ref` is our order number: BaridiMob and CCP transfers carry no note, so
 * nobody is asked to write it anywhere.
 */
export type ManualDetails = { ref: string; amountText: string; amount: number; ccp: string; ccpKey: string; rip: string; holder: string; whatsapp: string | null; rejectReason: string | null; name: string; phone: string };

/** The details for one manual checkout, from the service's payment settings, with the name and phone last given (or the account's name). */
// scoped: the payer's own checkout and name
export async function manualDetailsOf(c: Pick<BillingCheckout, "ref" | "amount" | "plan" | "period" | "userId"> & { rejectReason?: string | null; payerName?: string | null; payerPhone?: string | null }): Promise<ManualDetails> {
  const s = await manualPaymentSettings();
  let name = c.payerName ?? "";
  if (!name) {
    const [u] = await (await db("system")).select({ name: users.name }).from(users).where(eq(users.id, c.userId));
    name = u?.name ?? "";
  }
  return { ref: c.ref, amount: c.amount, amountText: formatMoney(c.amount, "DZD"), ccp: s.ccp, ccpKey: s.ccpKey, rip: s.rip, holder: s.holder, whatsapp: whatsappLink(s.whatsapp, c), rejectReason: c.rejectReason ?? null, name, phone: c.payerPhone ?? "" };
}

/** The payer's details on a manual payment, checked like mystore's order form. */
export type PayerContact = { name: string; phone: string };
const PHONE = /^[+0-9 ()-]{8,20}$/;
export function checkContact(c: Partial<PayerContact> | null | undefined): PayerContact {
  const name = (c?.name ?? "").trim().replace(/\s+/g, " ");
  const phone = (c?.phone ?? "").trim();
  if (name.length < 2 || name.length > 120) throw new OpError(t("checkout.errors.name"));
  if (!PHONE.test(phone)) throw new OpError(t("checkout.errors.phone"));
  return { name, phone };
}

const planName = (plan: string) => (plan in PLANS ? PLANS[plan as PlanId].name : plan);

// ——— Starting a checkout ———

/** `promo`: the waiting percent code taken off this one checkout (lib/promo.ts), already out of `amount`. */
export type Quote = { plan: PlanId; period: Period; seats: number; amount: number; promo: { code: string; pct: number; off: number; redemptionId: string } | null };

/** What this payer would pay for a plan, period and seats, after every check a plan change makes, less a waiting promo code. */
export async function quoteCheckout(scope: TenantScope, input: { plan: unknown; period: unknown; seats?: unknown }, now = new Date()): Promise<Quote> {
  const { plan, period, seats, sub } = await checkPlanChange(scope, input, now);
  const full = checkoutAmount(plan, period, seats, sub, now, await founderWindow());
  const code = await pendingPromo(await db("system"), scope.userId);
  const off = code ? Math.round((full * code.pct) / 100) : 0;
  return { plan, period, seats, amount: full - off, promo: code ? { code: code.code, pct: code.pct, off, redemptionId: code.redemptionId } : null };
}

export type Payer = { id: string; name: string; email: string };

/** Moves a checkout from some statuses to another, atomically: a double tap or a second webhook can't act twice. */
async function move(tx: Tx, id: string, from: CheckoutStatus[], set: Partial<typeof billingCheckouts.$inferInsert>) {
  const [row] = await tx
    .update(billingCheckouts)
    .set({ ...set, updatedAt: new Date() })
    .where(and(eq(billingCheckouts.id, id), inArray(billingCheckouts.status, from)))
    .returning();
  return row ?? null;
}

/**
 * Starts paying for a plan. A receipt waiting on us blocks a second payment;
 * any other unfinished checkout of this person's is cancelled, so only one is
 * open at a time. By card it returns SATIM's page to send them to.
 */
// scoped: the payer's own checkouts, after checkPlanChange's payer check
export async function startCheckout(scope: TenantScope, payer: Payer, input: { plan: unknown; period: unknown; seats?: unknown; method: unknown }, now = new Date()) {
  if (billingMode() !== "live") throw new OpError(t("billing.paySoon"));
  const method: CheckoutMethod | null = input.method === "slickpay" || input.method === "manual" ? input.method : null;
  if (!method) throw new OpError(t("checkout.errors.method"));
  const quote = await quoteCheckout(scope, input, now);
  if (quote.amount <= 0) throw new OpError(t("checkout.errors.nothingToPay"));

  const d = await db("system");
  const [waiting] = await d.select({ ref: billingCheckouts.ref }).from(billingCheckouts).where(and(eq(billingCheckouts.userId, payer.id), eq(billingCheckouts.status, "submitted")));
  if (waiting) throw new OpError(t("checkout.errors.waiting", { ref: waiting.ref }));

  // Card asks nothing more: SlickPay gets the account's name and email (lib/slickpay.ts).
  let card: { cfg: NonNullable<ReturnType<typeof slickpayConfig>> } | null = null;
  if (method === "slickpay") {
    const cfg = slickpayConfig();
    if (!cfg) throw new OpError(t("checkout.errors.cardUnavailable"));
    card = { cfg };
  } else if (!manualReady(await manualPaymentSettings())) {
    throw new OpError(t("checkout.errors.manualUnavailable"));
  }

  const secret = randomBytes(24).toString("base64url");
  const checkout = await d.transaction(async (tx) => {
    await tx
      .update(billingCheckouts)
      .set({ status: "cancelled", updatedAt: now })
      .where(and(eq(billingCheckouts.userId, payer.id), inArray(billingCheckouts.status, ["pending", "rejected"])));
    const [row] = await tx
      .insert(billingCheckouts)
      .values({ ref: newRef(now), userId: payer.id, workspaceId: scope.workspaceId, plan: quote.plan, period: quote.period, seats: quote.seats, amount: quote.amount, promoRedemptionId: quote.promo?.redemptionId ?? null, method, webhookSecretHash: card ? sha(secret) : null, payerName: card ? payer.name : null })
      .returning();
    return row;
  });
  if (!card) return { checkout, payUrl: null };

  const [first, ...rest] = payer.name.trim().split(/\s+/);
  try {
    const invoice = await createInvoice(card.cfg, {
      amount: quote.amount,
      returnUrl: link(`/settings/plan/return?ref=${checkout.ref}`),
      webhookUrl: link("/api/billing/slickpay"),
      webhookSignature: secret,
      ref: checkout.ref,
      firstname: first || payer.email,
      lastname: rest.join(" ") || first || payer.email,
      email: payer.email,
      item: t("checkout.invoiceItem", { plan: PLANS[quote.plan].name, period: t(quote.period === "year" ? "checkout.yearly" : "checkout.monthly"), seats: quote.seats }),
    });
    await d.update(billingCheckouts).set({ providerRef: invoice.id, payUrl: invoice.url, updatedAt: new Date() }).where(eq(billingCheckouts.id, checkout.id));
    return { checkout: { ...checkout, providerRef: invoice.id, payUrl: invoice.url }, payUrl: invoice.url };
  } catch (e) {
    // Kept on the row (shown in /admin/payments): why SATIM's page couldn't be opened.
    const why = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 300);
    await d.update(billingCheckouts).set({ status: "failed", rejectReason: why, updatedAt: new Date() }).where(eq(billingCheckouts.id, checkout.id));
    console.error("SlickPay invoice failed:", e instanceof Error ? e.message : e);
    throw new OpError(t("checkout.errors.cardFailed"));
  }
}

/** Gives up an unfinished checkout of one's own. */
// scoped: the payer's own checkout, by ref and user id
export async function cancelCheckout(payerId: string, ref: string) {
  if (!isRef(ref)) throw new OpError(t("checkout.errors.notFound"));
  const d = await db("system");
  const [row] = await d
    .update(billingCheckouts)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(and(eq(billingCheckouts.ref, ref), eq(billingCheckouts.userId, payerId), inArray(billingCheckouts.status, ["pending", "rejected"])))
    .returning({ id: billingCheckouts.id });
  if (!row) throw new OpError(t("checkout.errors.notFound"));
}

// ——— Card payments: confirmed by reading the invoice ———

export type CardResult = "paid" | "pending" | "failed" | "unknown";

/**
 * Asks SlickPay whether a card checkout was paid and, if so, applies it. Safe to
 * call any number of times, from anywhere (the return page, the webhook, the
 * cron job): it reads the invoice itself, and only one call can move the
 * checkout to paid, in the same transaction as the ledger row.
 */
// scoped: one checkout by its id; the payer comes from the row itself
export async function confirmCardCheckout(c: BillingCheckout, now = new Date()): Promise<CardResult> {
  if (c.status === "paid") return "paid";
  if (c.method !== "slickpay" || !c.providerRef) return "unknown";
  const cfg = slickpayConfig();
  if (!cfg) return "unknown";
  let state;
  try {
    state = await invoiceState(cfg, c.providerRef);
  } catch (e) {
    if (e instanceof SlickpayError) {
      console.error(`SlickPay check for ${c.ref} failed:`, e.message);
      return "unknown";
    }
    throw e;
  }
  if (!state.paid) return c.status === "failed" ? "failed" : "pending";
  const d = await db("system");
  // Paid, but not what we asked for: never apply it; an admin looks at it.
  if (state.amount !== null && state.amount !== c.amount) {
    await d.update(billingCheckouts).set({ status: "failed", rejectReason: `Paid ${state.amount}, expected ${c.amount}`, updatedAt: now }).where(eq(billingCheckouts.id, c.id));
    console.error(`SlickPay ${c.ref}: paid ${state.amount} DZD, expected ${c.amount}. Not applied.`);
    return "failed";
  }
  await d.transaction(async (tx) => {
    // A paid invoice wins over a checkout we'd given up on.
    const row = await move(tx, c.id, ["pending", "failed", "expired", "cancelled"], { status: "paid", paidAt: now });
    if (!row) return;
    await applyPayment(tx, { userId: row.userId, workspaceId: row.workspaceId, amount: row.amount, plan: row.plan, period: row.period, seats: row.seats, paidAt: now, provider: "slickpay", providerRef: row.providerRef ?? row.ref, startedAt: row.createdAt, checkoutId: row.id }, now);
  });
  return "paid";
}

/** The return page: the payer's own checkout by its ref, checked with SlickPay. */
// scoped: the payer's own checkout, by ref and user id
export async function returnFromCard(payerId: string, ref: string, now = new Date()) {
  if (!isRef(ref)) return null;
  const d = await db("system");
  const [c] = await d.select().from(billingCheckouts).where(and(eq(billingCheckouts.ref, ref), eq(billingCheckouts.userId, payerId)));
  if (!c) return null;
  const result = c.method === "slickpay" ? await confirmCardCheckout(c, now) : "unknown";
  const [fresh] = await d.select().from(billingCheckouts).where(eq(billingCheckouts.id, c.id));
  return { checkout: fresh, result };
}

/**
 * SlickPay's webhook. Its body is only a hint of which checkout to look at: the
 * ref in the metadata or note, else the invoice id. When the per-checkout
 * signature comes back it must match, and either way we read the invoice from
 * SlickPay before anything changes.
 */
// scoped: finds one checkout by its ref or SlickPay's invoice id, then trusts only SlickPay's own answer
export async function handleSlickpayWebhook(body: unknown, now = new Date()): Promise<CardResult | "ignored"> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const data = (b.data && typeof b.data === "object" ? b.data : {}) as Record<string, unknown>;
  const meta = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : typeof v === "string" ? safeJson(v) : {});
  const ref = [meta(b.webhook_meta_data).ref, meta(data.webhook_meta_data).ref, meta(b.meta_data).ref, b.note, data.note].find(isRef);
  const invoiceId = [b.id, data.id, b.invoice_id, data.invoice_id].find((v) => typeof v === "string" || typeof v === "number");
  const signature = [b.webhook_signature, data.webhook_signature, b.signature].find((v) => typeof v === "string") as string | undefined;
  const d = await db("system");
  const [c] = ref
    ? await d.select().from(billingCheckouts).where(eq(billingCheckouts.ref, ref))
    : invoiceId !== undefined
      ? await d.select().from(billingCheckouts).where(and(eq(billingCheckouts.method, "slickpay"), eq(billingCheckouts.providerRef, String(invoiceId))))
      : [];
  if (!c) return "ignored";
  if (signature !== undefined && !sameSecret(signature, c.webhookSecretHash)) return "ignored";
  return confirmCardCheckout(c, now);
}
function safeJson(s: string): Record<string, unknown> {
  try {
    const v = JSON.parse(s);
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

// ——— Manual payments: a receipt, then an admin ———

/** Where receipts are kept: AliOS storage, or a folder in .data for local runs without it. */
async function receiptStore(): Promise<ObjectStore> {
  const store = serviceStore();
  if (store) return store;
  if (process.env.NODE_ENV === "production") throw new OpError(t("checkout.errors.noStorage"));
  return localStore();
}

async function localStore(): Promise<ObjectStore> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  // Next to the embedded database, so a second local copy keeps its own receipts.
  const pglite = process.env.PGLITE_DIR && !process.env.PGLITE_DIR.startsWith("memory:") ? process.env.PGLITE_DIR : path.join(process.cwd(), ".data", "pglite");
  const root = path.join(path.dirname(pglite), "receipts");
  const at = (key: string) => path.join(root, ...key.split("/").filter((p) => p && p !== ".."));
  return {
    bucket: "local",
    signPut: async () => "",
    signGet: async () => "",
    head: async (key) => fs.stat(at(key)).then((s) => ({ bytes: s.size, contentType: null })).catch(() => null),
    get: async (key) => new Uint8Array(await fs.readFile(at(key))),
    put: async (key, body) => {
      await fs.mkdir(path.dirname(at(key)), { recursive: true });
      await fs.writeFile(at(key), body);
    },
    remove: async (keys) => {
      await Promise.all(keys.map((k) => fs.rm(at(k), { force: true })));
    },
  };
}

export type Receipt = { type: string; body: Uint8Array };

/** Checks a receipt before it's stored: an image or a PDF, up to 10 MB. */
export function checkReceipt(r: Receipt | null): asserts r is Receipt {
  if (!r || r.body.length === 0) throw new OpError(t("checkout.errors.receiptMissing"));
  if (!(RECEIPT_TYPES as readonly string[]).includes(r.type)) throw new OpError(t("checkout.errors.receiptType"));
  if (r.body.length > RECEIPT_MAX_BYTES) throw new OpError(t("checkout.errors.receiptSize"));
}

/**
 * The payer sends a manual payment for checking: their name and phone (as on
 * mystore's order form) and the receipt, the first time or again after a
 * rejection. The checkout then waits on an admin.
 */
// scoped: the payer's own checkout, by ref and user id
export async function submitReceipt(payerId: string, ref: string, receipt: Receipt | null, contact: Partial<PayerContact> | null, now = new Date()) {
  const who = checkContact(contact);
  checkReceipt(receipt);
  if (!isRef(ref)) throw new OpError(t("checkout.errors.notFound"));
  const d = await db("system");
  const [c] = await d.select().from(billingCheckouts).where(and(eq(billingCheckouts.ref, ref), eq(billingCheckouts.userId, payerId), eq(billingCheckouts.method, "manual")));
  if (!c || !["pending", "rejected"].includes(c.status)) throw new OpError(t("checkout.errors.notFound"));
  const key = `receipts/${c.ref}/${now.getTime()}.${EXT[receipt.type]}`;
  const store = await receiptStore();
  await store.put(key, receipt.body, receipt.type);
  const row = await d.transaction((tx) => move(tx, c.id, ["pending", "rejected"], { status: "submitted", payerName: who.name, payerPhone: who.phone, receiptKey: key, receiptType: receipt.type, rejectReason: null, submittedAt: now }));
  if (!row) {
    await store.remove([key]);
    throw new OpError(t("checkout.errors.notFound"));
  }
  // An older receipt that was rejected isn't needed any more.
  if (c.receiptKey && c.receiptKey !== key) await store.remove([c.receiptKey]).catch(() => {});
  await notifyAdmins(row).catch((e) => console.error("Payment notice failed:", e instanceof Error ? e.message : e));
  return row;
}

/** Tells the founder a receipt is waiting: Telegram when it's set up, else the server log. */
async function notifyAdmins(c: BillingCheckout) {
  const [who] = await (await db("system")).select({ email: users.email, name: users.name }).from(users).where(eq(users.id, c.userId));
  const text = t("checkout.notice", { ref: c.ref, name: c.payerName || who?.name || "", phone: c.payerPhone ?? "", email: who?.email ?? "", plan: planName(c.plan), amount: formatMoney(c.amount, "DZD"), link: link(`/admin/payments?show=submitted`) });
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_ADMIN_CHAT_ID;
  if (!token || !chat) {
    console.log(`\n--- payment to check\n${text}\n---\n`);
    return;
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Telegram answered ${res.status}`);
}

/** The receipt's bytes, for the admin console. */
export async function receiptOf(c: Pick<BillingCheckout, "receiptKey" | "receiptType">) {
  if (!c.receiptKey) return null;
  const store = await receiptStore();
  return { body: await store.get(c.receiptKey), type: c.receiptType ?? "application/octet-stream" };
}

// scoped: platform admin reading one checkout by id
async function checkoutById(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new OpError(t("checkout.errors.notFound"));
  const [c] = await (await db("system")).select().from(billingCheckouts).where(eq(billingCheckouts.id, id));
  if (!c) throw new OpError(t("checkout.errors.notFound"));
  return c;
}

async function emailPayer(c: BillingCheckout, kind: "approved" | "rejected") {
  const [who] = await (await db("system")).select({ email: users.email, name: users.name }).from(users).where(eq(users.id, c.userId));
  if (!who) return;
  // The day it was paid, in Algeria, where the payments are made.
  const paidOn = c.paidAt ? formatFullDay(c.paidAt.toLocaleDateString("en-CA", { timeZone: "Africa/Algiers" })) : "";
  const facts = {
    name: who.name,
    buddy: await buddyNameFor(c.userId),
    ref: c.ref,
    plan: planName(c.plan),
    seats: c.seats,
    billing: t(c.period === "year" ? "checkout.yearly" : "checkout.monthly"),
    amount: formatMoney(c.amount, "DZD"),
    paidOn,
    method: c.method === "manual" ? ("manual" as const) : ("card" as const),
    reason: c.rejectReason ?? "",
    planUrl: link("/settings/plan/plans"),
  };
  await sendEmail(who.email, kind === "approved" ? paymentApprovedEmail(facts) : paymentRejectedEmail(facts)).catch((e) => console.error("Payment email failed:", e instanceof Error ? e.message : e));
}

/** An admin approves a manual payment (logged as payment.approve): the plan is paid, exactly once. */
export async function approveCheckout(actor: AdminActor & { id: string }, checkoutId: string, reason: string, now = new Date()) {
  const why = requireReason(reason);
  const c = await checkoutById(checkoutId);
  if (c.method !== "manual" || c.status !== "submitted") throw new OpError(t("checkout.errors.notWaiting"));
  const row = await adminAction(actor, { action: "payment.approve", targetType: "user", targetId: c.userId, reason: why, detail: { ref: c.ref, amount: c.amount, plan: c.plan, period: c.period, seats: c.seats } }, async (tx) => {
    const moved = await move(tx, c.id, ["submitted"], { status: "paid", paidAt: now, decidedBy: actor.id });
    if (!moved) throw new OpError(t("checkout.errors.notWaiting"));
    await applyPayment(tx, { userId: moved.userId, workspaceId: moved.workspaceId, amount: moved.amount, plan: moved.plan, period: moved.period, seats: moved.seats, paidAt: now, provider: "manual", providerRef: `checkout:${moved.ref}`, startedAt: moved.createdAt, checkoutId: moved.id }, now);
    return moved;
  });
  await emailPayer(row, "approved");
  return row;
}

/** An admin rejects a receipt with the reason the payer reads (logged as payment.reject). They can upload again. */
export async function rejectCheckout(actor: AdminActor & { id: string }, checkoutId: string, customerReason: string, reason: string) {
  const why = requireReason(reason);
  const said = customerReason.trim().slice(0, 300);
  if (said.length < 3) throw new OpError(t("checkout.errors.rejectReason"));
  const c = await checkoutById(checkoutId);
  if (c.method !== "manual" || c.status !== "submitted") throw new OpError(t("checkout.errors.notWaiting"));
  const row = await adminAction(actor, { action: "payment.reject", targetType: "user", targetId: c.userId, reason: why, detail: { ref: c.ref, said } }, async (tx) => {
    const moved = await move(tx, c.id, ["submitted"], { status: "rejected", rejectReason: said, decidedBy: actor.id });
    if (!moved) throw new OpError(t("checkout.errors.notWaiting"));
    return moved;
  });
  await emailPayer(row, "rejected");
  return row;
}

// ——— Reading ———

/** The payer's unfinished checkout, if any: for the banner on Plan and billing. */
// scoped: the payer's own checkouts
export async function openCheckoutOf(payerId: string) {
  const d = await db("system");
  const [c] = await d
    .select()
    .from(billingCheckouts)
    .where(and(eq(billingCheckouts.userId, payerId), inArray(billingCheckouts.status, OPEN)))
    .orderBy(desc(billingCheckouts.createdAt))
    .limit(1);
  return c ?? null;
}

export const ADMIN_CHECKOUT_FILTERS = ["submitted", "pending", "paid", "rejected", "failed", "all"] as const;
export type AdminCheckoutFilter = (typeof ADMIN_CHECKOUT_FILTERS)[number];

/** Checkouts for the admin console, newest first, with who started each. */
// scoped: platform admin reading the service's checkouts
export async function listCheckouts(filter: AdminCheckoutFilter) {
  const d = await db("system");
  return d
    .select({ c: billingCheckouts, email: users.email, name: users.name })
    .from(billingCheckouts)
    .innerJoin(users, eq(users.id, billingCheckouts.userId))
    .where(filter === "all" ? undefined : eq(billingCheckouts.status, filter))
    .orderBy(desc(billingCheckouts.createdAt))
    .limit(300);
}

/** One checkout for the admin console's receipt view. */
export async function checkoutForAdmin(id: string) {
  return checkoutById(id);
}

// ——— The cron job ———

/**
 * Settles what was left unfinished: asks SlickPay about card checkouts from the
 * last day (the person may have closed the tab on SATIM's page), then gives up
 * card checkouts older than a day and manual ones with no receipt after a week.
 */
// scoped: the cron job's sweep over every checkout
export async function reconcileCheckouts(now = new Date()) {
  const d = await db("system");
  const cards = await d
    .select()
    .from(billingCheckouts)
    .where(and(eq(billingCheckouts.method, "slickpay"), eq(billingCheckouts.status, "pending"), lt(billingCheckouts.createdAt, new Date(now.getTime() - CARD_SETTLE)), gt(billingCheckouts.createdAt, new Date(now.getTime() - CARD_TTL - HOUR))))
    .limit(200);
  let paid = 0;
  for (const c of cards) if ((await confirmCardCheckout(c, now)) === "paid") paid++;
  const expiredCards = await d
    .update(billingCheckouts)
    .set({ status: "expired", updatedAt: now })
    .where(and(eq(billingCheckouts.method, "slickpay"), eq(billingCheckouts.status, "pending"), lt(billingCheckouts.createdAt, new Date(now.getTime() - CARD_TTL))))
    .returning({ id: billingCheckouts.id });
  const expiredManual = await d
    .update(billingCheckouts)
    .set({ status: "expired", updatedAt: now })
    .where(and(eq(billingCheckouts.method, "manual"), inArray(billingCheckouts.status, ["pending", "rejected"]), lt(billingCheckouts.updatedAt, new Date(now.getTime() - MANUAL_TTL))))
    .returning({ id: billingCheckouts.id });
  return { checked: cards.length, paid, expired: expiredCards.length + expiredManual.length };
}
