// Invoice arithmetic, kept free of React and the database so it can be tested.
// One rule holds throughout: an invoice's balance only ever counts payments
// recorded against that invoice. Earlier deposits are shown for context on a
// final invoice, never subtracted from it.

export const INVOICE_KINDS = ["standard", "deposit", "final"] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];

export const asKind = (k: string | null | undefined): InvoiceKind =>
  INVOICE_KINDS.includes(k as InvoiceKind) ? (k as InvoiceKind) : "standard";

const TITLES: Record<"fr" | "en", Record<InvoiceKind, string>> = {
  fr: { standard: "Facture", deposit: "Facture d'acompte", final: "Facture de solde" },
  en: { standard: "Invoice", deposit: "Deposit invoice", final: "Final invoice" },
};

/** "Facture d'acompte", "Final invoice"… */
export const invoiceTitle = (kind: string | null | undefined, language: string) => TITLES[language === "en" ? "en" : "fr"][asKind(kind)];

/** Rounds to the cent: 0.1 + 0.2 is 0.3. */
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** What a set of payment records adds up to, to the cent. */
export const sumPayments = (payments: { amount: number }[]) => round2(payments.reduce((s, p) => s + p.amount, 0));

export const lineAmount = (l: { quantity: number; unitPrice: number }) => round2(l.quantity * l.unitPrice);

export type PayStatus = "paid" | "partial" | "unpaid";

/** Paid in full, partly or not at all, from the same numbers the balance uses. */
export function payStatus(total: number, paid: number): PayStatus {
  if (total > 0 && round2(total - paid) <= 0) return "paid";
  return paid > 0 ? "partial" : "unpaid";
}

export type PriorInvoice = { id: string; number: string; issueDate: string; total: number; paid: number };

type InvoiceKey = { id: string; number: string; issueDate: string; currency: string };

/**
 * The deposit invoices a final invoice follows: same deal (the caller passes
 * only that deal's invoices), same currency, not void, issued before it.
 */
export function priorDeposits<T extends InvoiceKey & { kind: string; status: string }>(invoice: InvoiceKey, dealInvoices: T[]): T[] {
  return dealInvoices
    .filter(
      (i) =>
        i.id !== invoice.id &&
        i.kind === "deposit" &&
        i.status !== "void" &&
        i.currency === invoice.currency &&
        (i.issueDate < invoice.issueDate || (i.issueDate === invoice.issueDate && i.number < invoice.number)),
    )
    .sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.number.localeCompare(b.number));
}

export type InvoiceSummary = {
  kind: InvoiceKind;
  total: number;
  /** Payments applied to this invoice, never more than its total. */
  paid: number;
  balance: number;
  /** Paid beyond the total, if a client paid too much. */
  overpaid: number;
  status: PayStatus;
  /** Deposit invoices: this invoice's share of the project (0–1). */
  depositShare: number | null;
  /**
   * Deposit invoices with a project total: where the project stands. The
   * project balance counts money received on this deposit and the earlier
   * deposits; it is never the same thing as this invoice's balance.
   */
  deposit: {
    amount: number;
    projectTotal: number;
    share: number;
    projectPaid: number;
    projectBalance: number;
    projectOverpaid: number;
  } | null;
  /** Final invoices with a project total: how the balance was reached. */
  recap: {
    projectTotal: number;
    previous: (PriorInvoice & { status: PayStatus })[];
    previousTotal: number;
    expectedBalance: number;
    /** The invoice's total doesn't match project total minus earlier deposits. */
    mismatch: boolean;
  } | null;
};

export function summarizeInvoice(input: {
  kind: string | null | undefined;
  total: number;
  projectTotal: number | null | undefined;
  paid: number;
  previous?: PriorInvoice[];
}): InvoiceSummary {
  const kind = asKind(input.kind);
  const total = round2(input.total);
  const received = round2(Math.max(input.paid, 0));
  const project = input.projectTotal && input.projectTotal > 0 ? round2(input.projectTotal) : null;

  let recap: InvoiceSummary["recap"] = null;
  if (kind === "final" && project) {
    const previous = (input.previous ?? []).map((p) => ({ ...p, status: payStatus(p.total, p.paid) }));
    const previousTotal = round2(previous.reduce((s, p) => s + p.total, 0));
    const expectedBalance = round2(project - previousTotal);
    recap = { projectTotal: project, previous, previousTotal, expectedBalance, mismatch: Math.abs(expectedBalance - total) > 0.005 };
  }

  let deposit: InvoiceSummary["deposit"] = null;
  if (kind === "deposit" && project) {
    // Each payment belongs to one invoice, so adding the per-invoice sums can't count one twice.
    const projectPaid = round2(received + (input.previous ?? []).reduce((s, p) => s + Math.max(p.paid, 0), 0));
    deposit = {
      amount: total,
      projectTotal: project,
      share: total / project,
      projectPaid,
      projectBalance: round2(Math.max(project - projectPaid, 0)),
      projectOverpaid: round2(Math.max(projectPaid - project, 0)),
    };
  }

  return {
    kind,
    total,
    paid: Math.min(received, total),
    balance: round2(Math.max(total - received, 0)),
    overpaid: round2(Math.max(received - total, 0)),
    status: payStatus(total, received),
    depositShare: deposit?.share ?? null,
    deposit,
    recap,
  };
}

/**
 * The kind of an invoice created from milestones, and the project total it
 * refers to. Billing every milestone at once is a standard invoice; leaving
 * some for later is a deposit; billing the last ones after earlier invoices
 * is the final invoice.
 */
export function inferKind(
  pickedIds: string[],
  milestones: { id: string; amount: number; invoiceId: string | null }[],
): { kind: InvoiceKind; projectTotal: number | null } {
  if (!pickedIds.length) return { kind: "standard", projectTotal: null };
  const picked = new Set(pickedIds);
  const left = milestones.filter((m) => !m.invoiceId && !picked.has(m.id));
  const earlier = milestones.filter((m) => m.invoiceId && !picked.has(m.id));
  const kind: InvoiceKind = left.length ? "deposit" : earlier.length ? "final" : "standard";
  return { kind, projectTotal: kind === "standard" ? null : round2(milestones.reduce((s, m) => s + m.amount, 0)) };
}
