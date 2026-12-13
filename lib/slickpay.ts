import "server-only";

// SlickPay (P5.4): card payment in Algeria (CIB and Edahabia, through SATIM).
// https://developers.slick-pay.com: every call sends `Authorization: Bearer
// <public key>`. We create an invoice, send the person to its SATIM page, and
// read the invoice back to learn whether it was paid. A webhook or a return
// visit only ever makes us ask SlickPay again: the invoice we read is the truth,
// never what arrives in a request.
//
// SLICKPAY_KEY: the account's PUBLIC key (Ali's SlickPay dashboard). The private
//               key is refused with a 401: use "Test SlickPay" on Money › Payments.
// SLICKPAY_BASE_URL: https://prodapi.slick-pay.com/api/v2/ live (the default in production),
//                    https://devapi.slick-pay.com/api/v2/ sandbox (the default outside production).

const SANDBOX = "https://devapi.slick-pay.com/api/v2/";
const LIVE = "https://prodapi.slick-pay.com/api/v2/";

export type SlickpayConfig = { key: string; base: string };

export function slickpayConfig(): SlickpayConfig | null {
  const key = process.env.SLICKPAY_KEY;
  // Unset used to mean "off" in production, which hid card payment with no word why.
  const base = process.env.SLICKPAY_BASE_URL || (process.env.NODE_ENV === "production" ? LIVE : SANDBOX);
  if (!key || !base) return null;
  return { key, base: base.endsWith("/") ? base : `${base}/` };
}

export const isSlickpayAvailable = () => slickpayConfig() !== null;

export type NewInvoice = {
  amount: number;
  /** Where SATIM sends the person back after paying (or not). */
  returnUrl: string;
  webhookUrl: string;
  /** Our per-checkout secret: SlickPay sends it back with the webhook. */
  webhookSignature: string;
  ref: string;
  firstname: string;
  lastname: string;
  email: string;
  /** SlickPay requires an address on an invoice; we don't ask people for one (see ADDRESS). */
  address?: string;
  item: string;
};

/**
 * SlickPay requires an address on every invoice, but a card payment doesn't
 * need one and asking would only slow people down: the country stands in.
 * The phone isn't required, so it isn't sent.
 */
const ADDRESS = "Algérie";

/** SlickPay writes amounts as text, "9,000.00": digits and a dot are kept, thousands commas dropped. */
export function parseAmount(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : null;
}

export type InvoiceState = { paid: boolean; amount: number | null; status: string };

/** Tests swap the network out. */
let fetcher: typeof fetch = (...args) => fetch(...args);
export function setSlickpayFetchForTests(f: typeof fetch | null) {
  fetcher = f ?? ((...args) => fetch(...args));
}

export class SlickpayError extends Error {
  constructor(
    message: string,
    /** SlickPay's HTTP status, when it answered at all. */
    readonly status?: number,
  ) {
    super(message);
  }
}

async function call(cfg: SlickpayConfig, path: string, init: { method: "GET" | "POST"; body?: unknown }) {
  const res = await fetcher(cfg.base + path, {
    method: init.method,
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${cfg.key}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    // Creating an invoice takes SlickPay about 20 seconds (measured on the sandbox, 2026-11-29).
    signal: AbortSignal.timeout(init.method === "POST" ? 45_000 : 20_000),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new SlickpayError(`SlickPay answered ${res.status} with something that isn't JSON.`, res.status);
  }
  if (!res.ok) throw new SlickpayError(`SlickPay answered ${res.status}: ${String(json.message ?? "").slice(0, 200)}`, res.status);
  return json;
}

/** Creates the invoice and returns its id and the SATIM page to send the person to. */
export async function createInvoice(cfg: SlickpayConfig, i: NewInvoice): Promise<{ id: string; url: string }> {
  const json = await call(cfg, "users/invoices", {
    method: "POST",
    body: {
      amount: i.amount,
      url: i.returnUrl,
      firstname: i.firstname,
      lastname: i.lastname,
      email: i.email,
      address: i.address || ADDRESS,
      items: [{ name: i.item, price: i.amount, quantity: 1 }],
      webhook_url: i.webhookUrl,
      webhook_signature: i.webhookSignature,
      webhook_meta_data: { ref: i.ref },
      note: i.ref,
    },
  });
  const id = json.id ?? (json.data as Record<string, unknown> | undefined)?.id;
  const url = json.url ?? (json.data as Record<string, unknown> | undefined)?.url;
  if ((typeof id !== "number" && typeof id !== "string") || typeof url !== "string" || !/^https:\/\//.test(url)) throw new SlickpayError("SlickPay didn't return an invoice id and payment link.");
  return { id: String(id), url };
}

/**
 * Where the invoice stands, read from SlickPay. Paid only when SlickPay says the
 * invoice is completed (1). Its status label is French and may change
 * ("Initié" while waiting), so only `completed` counts, plus payment_status
 * when SlickPay sends one.
 */
export async function invoiceState(cfg: SlickpayConfig, id: string): Promise<InvoiceState> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new SlickpayError("Not an invoice id.");
  const json = await call(cfg, `users/invoices/${encodeURIComponent(id)}`, { method: "GET" });
  let data = json.data as unknown;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      data = {};
    }
  }
  const d = (data ?? {}) as Record<string, unknown>;
  const status = String(d.status ?? "unknown");
  const completed = Number(d.completed ?? json.completed ?? 0) === 1;
  const flag = d.payment_status === undefined || d.payment_status === null ? null : String(d.payment_status).toLowerCase();
  return { paid: completed && (flag === null || flag === "paid"), amount: parseAmount(d.amount), status };
}

/**
 * What stops card payment from working that we can tell without calling
 * SlickPay: no key, or an APP_URL SlickPay can't send people back to.
 */
export function slickpaySetupProblems(env: Record<string, string | undefined> = process.env): ("noKey" | "appUrl")[] {
  const problems: ("noKey" | "appUrl")[] = [];
  if (!env.SLICKPAY_KEY) problems.push("noKey");
  const app = env.APP_URL ?? "";
  if (!/^https:\/\//.test(app) || /localhost|127\.0\.0\.1/.test(app)) problems.push("appUrl");
  return problems;
}

export type SlickpayCheck = { ok: true } | { ok: false; reason: "badKey" | "noAccount" | "other"; message: string };

/**
 * Read-only calls that tell whether card payment can work: SlickPay accepts the
 * key, and the account has a bank account to be paid into. Without one, SlickPay
 * answers every new invoice with a bare 500 "Server Error" (seen in production,
 * 2026-12-07), which says nothing about why.
 */
export async function checkSlickpay(cfg: SlickpayConfig): Promise<SlickpayCheck> {
  try {
    const json = await call(cfg, "users/accounts", { method: "GET" });
    const accounts = Array.isArray(json.data) ? json.data : [];
    if (accounts.length === 0) return { ok: false, reason: "noAccount", message: "No bank account on the SlickPay account." };
    return { ok: true };
  } catch (e) {
    if (e instanceof SlickpayError) return { ok: false, reason: e.status === 401 || e.status === 403 ? "badKey" : "other", message: e.message };
    return { ok: false, reason: "other", message: e instanceof Error ? e.message : String(e) };
  }
}
