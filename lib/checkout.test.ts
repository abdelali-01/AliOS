// Paying for a plan (P5.4): the amount is the server's, a card payment counts
// only once SlickPay says the invoice is paid (whatever a request claims), a
// manual payment only once an admin approves its receipt, and either way the
// ledger gets exactly one row. SlickPay is a fake here (setSlickpayFetchForTests),
// and so is the bucket (setStoresForTests).
import { before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { TenantScope } from "./scope";
import type { ObjectStore } from "./storage";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
process.env.BILLING_MODE = "live";
process.env.SLICKPAY_KEY = "test-key";
process.env.SLICKPAY_BASE_URL = "https://slickpay.test/api/v2/";

const DAY = 86_400_000;
const why = "Checked the receipt against the CCP statement";
const admin = { id: "", email: "admin@pay.test" };
let karim: TenantScope;
let other: TenantScope;
const karimUser = { id: "", name: "Karim Benali", email: "karim@pay.test" };

const objects = new Map<string, Uint8Array>();
const fakeStore: ObjectStore = {
  bucket: "fake",
  signPut: async () => "",
  signGet: async () => "",
  head: async (k) => (objects.has(k) ? { bytes: objects.get(k)!.length, contentType: null } : null),
  get: async (k) => objects.get(k)!,
  put: async (k, b) => void objects.set(k, b),
  remove: async (ks) => ks.forEach((k) => objects.delete(k)),
};

/** SlickPay, in memory: invoices it made, and whether each was paid. */
const invoices = new Map<string, { amount: number; paid: boolean; body: Record<string, unknown> }>();
let nextInvoice = 100;
let failCreate = false;
const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer test-key");
  if (url.endsWith("users/invoices") && init?.method === "POST") {
    if (failCreate) return new Response(JSON.stringify({ message: "down" }), { status: 500 });
    const body = JSON.parse(String(init.body));
    const id = String(nextInvoice++);
    invoices.set(id, { amount: body.amount, paid: false, body });
    return Response.json({ success: 1, message: "Invoice created successfully.", id: Number(id), url: `https://slickpay.test/satim/payment/${id}` });
  }
  const m = url.match(/users\/invoices\/(\w+)$/);
  if (m && invoices.has(m[1])) {
    const inv = invoices.get(m[1])!;
    // Shaped like the real sandbox (2026-11-29): the amount as text, completed 0 or 1, a French status, no payment_status.
    const text = inv.amount.toLocaleString("en-US", { minimumFractionDigits: 2 });
    return Response.json({ success: 1, completed: inv.paid ? 1 : 0, data: { id: Number(m[1]), completed: inv.paid ? 1 : 0, status: inv.paid ? "Payé" : "Initié", amount: text } });
  }
  return new Response("{}", { status: 404 });
}) as typeof fetch;

const png = (bytes = 2000) => ({ type: "image/png", body: new Uint8Array(bytes).fill(7) });
const who = { name: "Karim Benali", phone: "0555 12 34 56" };

before(async () => {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const { setStoresForTests } = await import("./storage");
  const { setSlickpayFetchForTests } = await import("./slickpay");
  setStoresForTests(() => fakeStore);
  setSlickpayFetchForTests(fakeFetch);
  const sys = await db("system");
  // These tests are about list prices: the founder window (founder.test.ts) is closed here.
  await sys.insert(schema.platformSettings).values({ key: "founder", value: { endsAt: "2026-01-01T00:00:00Z" } });
  const [a] = await sys.insert(schema.users).values({ email: admin.email, name: "Admin", passwordHash: "x", adminRole: "owner" }).returning();
  admin.id = a.id;
  const [k] = await sys.insert(schema.users).values({ email: karimUser.email, name: karimUser.name, passwordHash: "x" }).returning();
  karimUser.id = k.id;
  karim = { workspaceId: await sys.transaction((tx) => createPersonalWorkspace(tx, k.id)), userId: k.id, role: "owner" };
  const [o] = await sys.insert(schema.users).values({ email: "other@pay.test", name: "Other", passwordHash: "x" }).returning();
  other = { workspaceId: await sys.transaction((tx) => createPersonalWorkspace(tx, o.id)), userId: o.id, role: "owner" };
});

/** Each test starts from a clean slate of checkouts, payments and a trialing Solo plan. */
beforeEach(async () => {
  const { db, schema } = await import("./db");
  const sys = await db("system");
  await sys.delete(schema.billingCheckouts);
  await sys.delete(schema.offerRedemptions); // a spent code points at its payment
  await sys.delete(schema.billingPayments);
  await sys.update(schema.subscriptions).set({ plan: "solo", period: "month", status: "trialing", seats: 1, currentPeriodEnd: null, customPrice: null, discountPct: null, discountUntil: null });
  failCreate = false;
});

async function ledger(userId: string) {
  const { db, schema } = await import("./db");
  return (await db("system")).select().from(schema.billingPayments).where(eq(schema.billingPayments.userId, userId));
}
async function subOf(userId: string) {
  const { subscriptionOf } = await import("./subscriptions");
  return subscriptionOf(userId);
}
async function setManual() {
  const { setManualPaymentSettings } = await import("./checkout");
  await setManualPaymentSettings(admin, { ccp: "0012345678", ccpKey: "42", rip: "00799999001234567842", holder: "Ali Founder", whatsapp: "+213 555 00 00 00" });
}

describe("amounts and references", () => {
  test("the list price, a year as 10 months, and an offer's locked price or running discount", async () => {
    const { checkoutAmount } = await import("./checkout");
    const now = new Date("2026-11-29T10:00:00Z");
    assert.equal(checkoutAmount("pro", "month", 1, {}, now), 1900);
    assert.equal(checkoutAmount("pro", "year", 1, {}, now), 19000);
    assert.equal(checkoutAmount("team", "month", 3, {}, now), 4500);
    assert.equal(checkoutAmount("pro", "month", 1, { customPrice: 1000 }, now), 1000);
    assert.equal(checkoutAmount("pro", "year", 1, { customPrice: 1000 }, now), 10000);
    assert.equal(checkoutAmount("pro", "month", 1, { discountPct: 50, discountUntil: new Date(now.getTime() + DAY) }, now), 950);
    assert.equal(checkoutAmount("pro", "month", 1, { discountPct: 50, discountUntil: new Date(now.getTime() - DAY) }, now), 1900, "an ended discount doesn't count");
  });

  test("references read like AL-261129-7KQ4, with no 0, O, 1 or I", async () => {
    const { newRef, isRef } = await import("./checkout");
    for (let i = 0; i < 50; i++) {
      const ref = newRef(new Date("2026-11-29T10:00:00Z"));
      assert.match(ref, /^AL-261129-[A-HJ-NP-Z2-9]{4}$/);
      assert.ok(isRef(ref));
    }
    assert.equal(isRef("AL-261129-7KQ4'; drop"), false);
  });
});

describe("reading SlickPay's answers", () => {
  test("amounts written as text, and paid only when completed", async () => {
    const { parseAmount } = await import("./slickpay");
    assert.equal(parseAmount("9,000.00"), 9000);
    assert.equal(parseAmount("19,000.00"), 19000);
    assert.equal(parseAmount(1900), 1900);
    assert.equal(parseAmount(""), null);
    assert.equal(parseAmount("abc"), null);
  });
});

describe("manual payment details", () => {
  test("are checked and cleaned before they're saved, and logged", async () => {
    const { setManualPaymentSettings, manualPaymentSettings, manualReady } = await import("./checkout");
    const { listAudit } = await import("./admin-audit");
    await assert.rejects(setManualPaymentSettings(admin, { ccp: "12a", ccpKey: "42", rip: "", holder: "A", whatsapp: "" }), /digits only/);
    await assert.rejects(setManualPaymentSettings(admin, { ccp: "123456", ccpKey: "4", rip: "", holder: "A", whatsapp: "" }), /2 digits/);
    await setManual();
    const s = await manualPaymentSettings();
    assert.deepEqual(s, { ccp: "0012345678", ccpKey: "42", rip: "00799999001234567842", holder: "Ali Founder", whatsapp: "213555000000" });
    assert.ok(manualReady(s));
    assert.equal((await listAudit({ limit: 1 }))[0].action, "payment.settings");
  });

  test("the WhatsApp link carries the reference, plan and amount, nothing personal", async () => {
    const { whatsappLink } = await import("./checkout");
    const url = whatsappLink("213555000000", { ref: "AL-261129-7KQ4", plan: "pro", period: "year", amount: 19000 })!;
    assert.ok(url.startsWith("https://wa.me/213555000000?text="));
    const text = decodeURIComponent(url.split("text=")[1]);
    assert.match(text, /AL-261129-7KQ4/);
    assert.match(text, /Pro/);
    assert.doesNotMatch(text, /karim|@/i);
  });
});

describe("starting a checkout", () => {
  test("needs live billing, the payer, and a plan that fits", async () => {
    const { startCheckout } = await import("./checkout");
    process.env.BILLING_MODE = "free";
    await assert.rejects(startCheckout(karim, karimUser, { plan: "pro", period: "month", method: "manual" }), /Online payment opens/);
    process.env.BILLING_MODE = "live";
    await assert.rejects(startCheckout({ ...karim, role: "member" }, karimUser, { plan: "pro", period: "month", method: "manual" }), /owners and admins/);
    await assert.rejects(startCheckout(karim, karimUser, { plan: "team", period: "month", method: "manual" }), /Team is for team workspaces/);
    await assert.rejects(startCheckout(karim, karimUser, { plan: "pro", period: "month", method: "bitcoin" }), /Choose how to pay/);
  });

  test("by card asks nothing more: SlickPay gets the server's amount and the account's name and email", async () => {
    const { startCheckout } = await import("./checkout");
    const { checkout, payUrl } = await startCheckout(karim, karimUser, { plan: "pro", period: "year", method: "slickpay" });
    assert.equal(checkout.amount, 19000);
    assert.equal(payUrl, `https://slickpay.test/satim/payment/${checkout.providerRef}`);
    const sent = invoices.get(checkout.providerRef!)!.body;
    assert.equal(sent.amount, 19000);
    assert.equal(sent.firstname, "Karim");
    assert.equal(sent.lastname, "Benali");
    assert.equal(sent.email, karimUser.email);
    assert.equal(sent.address, "Algérie", "SlickPay requires an address; nobody is asked for one");
    assert.equal(sent.phone, undefined, "no phone is sent");
    assert.match(String(sent.url), new RegExp(`/settings/plan/return\\?ref=${checkout.ref}$`));
    assert.match(String(sent.webhook_url), /\/api\/billing\/slickpay$/);
    assert.equal((sent.webhook_meta_data as { ref: string }).ref, checkout.ref);
  });

  test("a SlickPay outage fails the checkout cleanly", async () => {
    const { startCheckout, openCheckoutOf } = await import("./checkout");
    failCreate = true;
    await assert.rejects(startCheckout(karim, karimUser, { plan: "pro", period: "month", method: "slickpay" }), /didn't open/);
    assert.equal(await openCheckoutOf(karim.userId), null, "nothing left open");
  });

  test("only one is open at a time: a new one cancels the unfinished one", async () => {
    const { startCheckout, openCheckoutOf } = await import("./checkout");
    await setManual();
    const first = await startCheckout(karim, karimUser, { plan: "solo", period: "month", method: "manual" });
    const second = await startCheckout(karim, karimUser, { plan: "pro", period: "month", method: "manual" });
    const open = await openCheckoutOf(karim.userId);
    assert.equal(open?.ref, second.checkout.ref);
    assert.notEqual(first.checkout.ref, second.checkout.ref);
  });
});

describe("card payments", () => {
  test("a waiting code takes its percent off one checkout, then the price is back", async () => {
    const { createOffer } = await import("./offers");
    const { createPromoCode, redeemPromo } = await import("./promo");
    const { quoteCheckout, startCheckout, returnFromCard } = await import("./checkout");
    const offer = await createOffer(admin, { name: "20% once", kind: "percent_off", value: 20 });
    await createPromoCode(admin, { code: "TWENTY", offerId: offer.id });
    await redeemPromo(karim.workspaceId, karim.userId, "TWENTY");
    const q = await quoteCheckout(karim, { plan: "solo", period: "month" });
    assert.deepEqual([q.amount, q.promo?.code, q.promo?.pct, q.promo?.off], [720, "TWENTY", 20, 180]);
    const { checkout } = await startCheckout(karim, karimUser, { plan: "solo", period: "month", method: "slickpay" });
    assert.equal(checkout.amount, 720);
    invoices.get(checkout.providerRef!)!.paid = true;
    await returnFromCard(karim.userId, checkout.ref);
    const after = await quoteCheckout(karim, { plan: "solo", period: "month" });
    assert.deepEqual([after.amount, after.promo], [900, null]);
  });

  test("a checkout started at full price before a code was typed doesn't spend the code", async () => {
    const { createOffer } = await import("./offers");
    const { createPromoCode, redeemPromo, pendingPromo } = await import("./promo");
    const { startCheckout, returnFromCard } = await import("./checkout");
    const { db } = await import("./db");
    const offer = await createOffer(admin, { name: "10% once", kind: "percent_off", value: 10 });
    await createPromoCode(admin, { code: "LATECOMER", offerId: offer.id });
    const { checkout } = await startCheckout(karim, karimUser, { plan: "solo", period: "month", method: "slickpay" });
    assert.equal(checkout.amount, 900);
    await redeemPromo(karim.workspaceId, karim.userId, "LATECOMER");
    invoices.get(checkout.providerRef!)!.paid = true;
    await returnFromCard(karim.userId, checkout.ref);
    const still = await pendingPromo(await db("system"), karim.userId);
    assert.deepEqual([still?.code, still?.pct], ["LATECOMER", 10], "still waiting for a payment it's taken off");
  });

  async function startCard() {
    const { startCheckout } = await import("./checkout");
    return (await startCheckout(karim, karimUser, { plan: "pro", period: "month", method: "slickpay" })).checkout;
  }

  test("coming back unpaid changes nothing; paid, the plan is applied once", async () => {
    const { returnFromCard } = await import("./checkout");
    const c = await startCard();
    const unpaid = await returnFromCard(karim.userId, c.ref);
    assert.equal(unpaid?.result, "pending");
    assert.equal((await subOf(karim.userId)).status, "trialing");

    invoices.get(c.providerRef!)!.paid = true;
    const paid = await returnFromCard(karim.userId, c.ref);
    assert.equal(paid?.result, "paid");
    assert.equal(paid?.checkout.status, "paid");
    const s = await subOf(karim.userId);
    assert.deepEqual([s.status, s.plan, s.period], ["active", "pro", "month"]);
    const rows = await ledger(karim.userId);
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].provider, rows[0].providerRef, rows[0].amount], ["slickpay", c.providerRef, 1900]);
  });

  test("the webhook and the return arriving together still make one ledger row", async () => {
    const { returnFromCard, handleSlickpayWebhook } = await import("./checkout");
    const c = await startCard();
    invoices.get(c.providerRef!)!.paid = true;
    await Promise.all([returnFromCard(karim.userId, c.ref), handleSlickpayWebhook({ id: c.providerRef }), handleSlickpayWebhook({ webhook_meta_data: { ref: c.ref } }), returnFromCard(karim.userId, c.ref)]);
    assert.equal((await ledger(karim.userId)).length, 1);
    const end = (await subOf(karim.userId)).currentPeriodEnd!;
    // One month after the 7-day trial (its days are kept, launch B2), not four.
    assert.ok(end.getTime() - Date.now() < 7 * DAY + 32 * DAY);
  });

  test("a forged webhook can't pay: we only believe SlickPay's own answer", async () => {
    const { handleSlickpayWebhook } = await import("./checkout");
    const c = await startCard();
    assert.equal(await handleSlickpayWebhook({ id: c.providerRef, payment_status: "paid", completed: 1, amount: 1900 }), "pending");
    assert.equal(await handleSlickpayWebhook({ webhook_meta_data: { ref: c.ref }, webhook_signature: "guessed" }), "ignored");
    assert.equal(await handleSlickpayWebhook({ note: "AL-000000-ZZZZ" }), "ignored");
    assert.equal(await handleSlickpayWebhook("not even an object"), "ignored");
    assert.equal((await ledger(karim.userId)).length, 0);
    assert.equal((await subOf(karim.userId)).status, "trialing");
  });

  test("an invoice paid for a different amount is never applied", async () => {
    const { returnFromCard } = await import("./checkout");
    const c = await startCard();
    invoices.set(c.providerRef!, { ...invoices.get(c.providerRef!)!, amount: 100, paid: true });
    const r = await returnFromCard(karim.userId, c.ref);
    assert.equal(r?.result, "failed");
    assert.equal((await ledger(karim.userId)).length, 0);
  });

  test("someone else's reference shows nothing", async () => {
    const { returnFromCard } = await import("./checkout");
    const c = await startCard();
    assert.equal(await returnFromCard(other.userId, c.ref), null);
  });

  test("the cron job settles a card payment whose person never came back, and expires stale ones", async () => {
    const { reconcileCheckouts } = await import("./checkout");
    const { db, schema } = await import("./db");
    const paidLater = await startCard();
    invoices.get(paidLater.providerRef!)!.paid = true;
    const r1 = await reconcileCheckouts(new Date(Date.now() + 20 * 60_000));
    assert.equal(r1.paid, 1);
    assert.equal((await ledger(karim.userId)).length, 1);

    const abandoned = await startCard();
    await reconcileCheckouts(new Date(Date.now() + 2 * DAY));
    const [row] = await (await db("system")).select().from(schema.billingCheckouts).where(eq(schema.billingCheckouts.id, abandoned.id));
    assert.equal(row.status, "expired");
  });
});

describe("manual payments", () => {
  test("receipt, reject with a reason, receipt again, approve: one payment, plan active", async () => {
    const { startCheckout, submitReceipt, rejectCheckout, approveCheckout, openCheckoutOf } = await import("./checkout");
    const { listAudit } = await import("./admin-audit");
    await setManual();
    const { checkout: c } = await startCheckout(karim, karimUser, { plan: "pro", period: "year", method: "manual" });
    assert.equal(c.amount, 19000);

    await assert.rejects(submitReceipt(karim.userId, c.ref, { type: "text/html", body: new Uint8Array(10) }, who), /picture/);
    await assert.rejects(submitReceipt(karim.userId, c.ref, png(11 * 1024 * 1024), who), /over 10 MB/);
    await assert.rejects(submitReceipt(karim.userId, c.ref, null, who), /Choose the receipt/);
    await assert.rejects(submitReceipt(other.userId, c.ref, png(), who), /can't be found/, "only the payer uploads to their checkout");

    // The same fields as mystore's order form: a full name and a phone.
    await assert.rejects(submitReceipt(karim.userId, c.ref, png(), { name: "K", phone: "0555123456" }), /full name/);
    await assert.rejects(submitReceipt(karim.userId, c.ref, png(), { name: "Karim Benali", phone: "call me" }), /phone number/);
    await assert.rejects(submitReceipt(karim.userId, c.ref, png(), null), /full name/);
    const sent = await submitReceipt(karim.userId, c.ref, png(), who);
    assert.deepEqual([sent.payerName, sent.payerPhone], ["Karim Benali", "0555 12 34 56"]);
    assert.equal(sent.status, "submitted");
    assert.ok(objects.has(sent.receiptKey!));
    // While it waits on us, no second payment can start.
    await assert.rejects(startCheckout(karim, karimUser, { plan: "pro", period: "month", method: "manual" }), /still checking/);

    await assert.rejects(rejectCheckout(admin, c.id, "x", why), /what's wrong/);
    await rejectCheckout(admin, c.id, "The amount on the receipt is 1 900 DA", why);
    const rejected = await openCheckoutOf(karim.userId);
    assert.deepEqual([rejected?.status, rejected?.rejectReason], ["rejected", "The amount on the receipt is 1 900 DA"]);
    assert.equal((await subOf(karim.userId)).status, "trialing", "a rejection changes nothing");

    const again = await submitReceipt(karim.userId, c.ref, png(3000), who);
    assert.equal(again.status, "submitted");
    assert.equal(objects.has(sent.receiptKey!), false, "the rejected receipt is removed");

    await approveCheckout(admin, c.id, why);
    const s = await subOf(karim.userId);
    assert.deepEqual([s.status, s.plan, s.period], ["active", "pro", "year"]);
    const rows = await ledger(karim.userId);
    assert.deepEqual(rows.map((r) => [r.provider, r.providerRef, r.amount]), [["manual", `checkout:${c.ref}`, 19000]]);
    await assert.rejects(approveCheckout(admin, c.id, why), /isn't waiting/, "approving twice does nothing");
    assert.equal((await ledger(karim.userId)).length, 1);
    const actions = (await listAudit({ targetId: karim.userId, limit: 5 })).map((e) => e.action);
    assert.ok(actions.includes("payment.approve") && actions.includes("payment.reject"));
  });

  test("approving needs a written reason", async () => {
    const { startCheckout, submitReceipt, approveCheckout } = await import("./checkout");
    await setManual();
    const { checkout: c } = await startCheckout(karim, karimUser, { plan: "solo", period: "month", method: "manual" });
    await submitReceipt(karim.userId, c.ref, png(), who);
    await assert.rejects(approveCheckout(admin, c.id, "ok"), /Say why/);
  });

  test("a manual checkout with no receipt expires after a week", async () => {
    const { startCheckout, reconcileCheckouts } = await import("./checkout");
    const { db, schema } = await import("./db");
    await setManual();
    const { checkout: c } = await startCheckout(karim, karimUser, { plan: "solo", period: "month", method: "manual" });
    await reconcileCheckouts(new Date(Date.now() + 3 * DAY));
    const sys = await db("system");
    assert.equal((await sys.select().from(schema.billingCheckouts).where(eq(schema.billingCheckouts.id, c.id)))[0].status, "pending");
    await reconcileCheckouts(new Date(Date.now() + 8 * DAY));
    assert.equal((await sys.select().from(schema.billingCheckouts).where(and(eq(schema.billingCheckouts.id, c.id))))[0].status, "expired");
  });
});

describe("recording a payment by hand still works", () => {
  test("recordManualPayment goes through the same ledger step", async () => {
    const { recordManualPayment } = await import("./payments");
    await recordManualPayment(admin, karim.workspaceId, { amount: 900, plan: "solo", period: "month", seats: 1, method: "cash" }, why);
    const rows = await ledger(karim.userId);
    assert.equal(rows.length, 1);
    assert.match(rows[0].providerRef, /^cash:/);
    assert.equal((await subOf(karim.userId)).status, "active");
  });
});
