import type { Invoice } from "./db/schema";
import { formatMoney } from "./format";
import { lineAmount, round2 } from "./invoice-totals";

export const PAYMENT_METHODS = [
  "Bank transfer",
  "CCP",
  "BaridiMob",
  "Cash",
  "PayPal",
  "Wise",
  "Payoneer",
  "Other",
] as const;

/** How payment methods read on a French invoice. Anything else prints as typed. */
export const PAYMENT_METHOD_FR: Record<string, string> = {
  "Bank transfer": "Virement bancaire",
  Cash: "Espèces",
  Other: "Autre",
};

export const EXPENSE_CATEGORIES = [
  "Hosting",
  "Domain",
  "Software",
  "Subcontractor",
  "Hardware",
  "Ads",
  "Other",
] as const;

export type Rates = Record<string, number>;

/** Rates are "DZD per unit"; convert through DZD. */
export function convert(amount: number, from: string, to: string, rates: Rates) {
  if (from === to) return amount;
  const toDzd = from === "DZD" ? 1 : rates[from];
  const fromDzd = to === "DZD" ? 1 : rates[to];
  if (!toDzd || !fromDzd) return 0;
  return (amount * toDzd) / fromDzd;
}

/** "≈ 5 400 DA" for a foreign amount, or null when it's already DZD or has no rate. */
export function inDzd(amount: number, currency: string, rates: Rates) {
  if (currency === "DZD" || !rates[currency]) return null;
  return `≈ ${formatMoney(Math.round(convert(amount, currency, "DZD", rates)), "DZD")}`;
}

export function sumIn(
  items: { amount: number; currency: string }[],
  base: string,
  rates: Rates,
) {
  return items.reduce((s, i) => s + convert(i.amount, i.currency, base, rates), 0);
}

/** Adds the lines as they're shown, each rounded to the cent, so the total always matches them. */
export function lineTotal(lines: { quantity: number; unitPrice: number }[]) {
  return round2(lines.reduce((s, l) => s + lineAmount(l), 0));
}

export function canConvert(from: string, to: string, rates: Rates) {
  return from === to || ((from === "DZD" || !!rates[from]) && (to === "DZD" || !!rates[to]));
}

/** Currencies in use that can't be added to the totals, because no rate is saved for them. */
export function currenciesWithoutRate(currencies: Iterable<string>, base: string, rates: Rates) {
  return [...new Set(currencies)].filter((c) => !canConvert(c, base, rates));
}

export type InvoiceState = "draft" | "sent" | "partial" | "paid" | "overdue" | "void";

export function invoiceState(inv: Invoice, paid: number, today: string): InvoiceState {
  if (inv.status === "void") return "void";
  if (inv.total > 0 && Math.round((inv.total - paid) * 100) <= 0) return "paid";
  if (inv.status === "draft") return "draft";
  if (inv.dueDate && inv.dueDate < today) return "overdue";
  return paid > 0 ? "partial" : "sent";
}

export const INVOICE_STATE_LABEL: Record<InvoiceState, string> = {
  draft: "Draft",
  sent: "Sent",
  partial: "Partly paid",
  paid: "Paid",
  overdue: "Overdue",
  void: "Void",
};


export type Period = "3m" | "6m" | "12m" | "ytd";

export const PERIODS: { key: Period; label: string; short: string }[] = [
  { key: "3m", label: "Last 3 months", short: "3M" },
  { key: "6m", label: "Last 6 months", short: "6M" },
  { key: "12m", label: "Last 12 months", short: "12M" },
  { key: "ytd", label: "This year", short: "YTD" },
];

export function parsePeriod(raw: unknown): Period {
  return PERIODS.some((p) => p.key === raw) ? (raw as Period) : "6m";
}

/** "2026-10" plus n months. */
export function addMonths(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** The months a period covers, oldest first, ending with the current month. */
export function periodMonths(period: Period, currentMonth: string) {
  const count = period === "ytd" ? Number(currentMonth.slice(5, 7)) : Number(period.replace("m", ""));
  return Array.from({ length: count }, (_, i) => addMonths(currentMonth, i - count + 1));
}

/** Where a retainer or recurring item lives: its lead, its project, or the Money page. */
export function recurringHref(r: { dealId: string | null; projectId: string | null }) {
  if (r.dealId) return `/leads/${r.dealId}?tab=money`;
  if (r.projectId) return `/projects/${r.projectId}?tab=money`;
  return "/money?tab=retainers";
}
