import type { Deal, Invoice, Milestone, Settings } from "./db/schema";
import { invoiceTitle, summarizeInvoice, type PriorInvoice } from "./invoice-totals";
import { p, paragraphs, ul, type Variables } from "./rich-text";
import { formatBudget, formatMoney } from "./format";
import { bankLines, statusLabel } from "./legal";
import { invoiceMoney, longDateLabel as longDate } from "./pdf/dates";

// Values for {{…}} placeholders. Pure, so it runs anywhere (and in tests).

export { longDate };

/** Values for {{…}} placeholders, built from the deal and your profile. */
export function buildVariables({
  deal,
  profile,
  ownerName,
  ownerEmail,
  milestones,
  language,
  today,
}: {
  deal: Deal;
  profile: Omit<Settings, "workspaceId" | "updatedAt">;
  ownerName: string;
  ownerEmail: string;
  milestones: Milestone[];
  language: string;
  today: string;
}): Variables {
  const fr = language === "fr";
  const name = profile.businessName || ownerName;
  const client = deal.contactName ?? "";
  const company = deal.company && deal.company !== client ? deal.company : "";
  const schedule = milestones.length
    ? [
        ul(
          ...milestones.map((m) =>
            [
              m.label,
              formatMoney(m.amount, deal.currency),
              m.dueDate ? (fr ? `le ${longDate(m.dueDate, language)}` : `due ${longDate(m.dueDate, language)}`) : "",
            ]
              .filter(Boolean)
              .join(", "),
          ),
        ),
      ]
    : [p(fr ? "100 % à la livraison." : "100% on delivery.")];

  return {
    text: {
      "client.name": client,
      "client.company": deal.company ?? "",
      // "Karim Benali, Acme", or the person alone when there is no company.
      "client.full": [client, company].filter(Boolean).join(", "),
      "client.email": deal.email ?? "",
      "client.phone": deal.phone ?? deal.whatsapp ?? "",
      "client.country": deal.country ?? "",
      "client.address": deal.clientAddress ?? "",
      "client.nif": deal.clientNif ?? "",
      "client.rc": deal.clientRc ?? "",
      "project.title": deal.title,
      "project.type": deal.projectType ?? "",
      "project.idea": deal.idea ?? "",
      "project.description": deal.description ?? "",
      "project.deadline": longDate(deal.deadline, language) || (fr ? "la date convenue" : "the agreed date"),
      budget: formatBudget(deal.budgetMin, deal.budgetMax, deal.currency) || (fr ? "à définir" : "to be agreed"),
      today: longDate(today, language),
      "me.name": name,
      "me.legalName": profile.legalName || name,
      "me.address": profile.address ?? "",
      "me.legalIds": profile.legalIds ?? "",
      "me.status": statusLabel(profile.legalStatus, language),
      "me.nif": profile.nif ?? "",
      "me.rc": profile.rc ?? "",
      "me.rib": profile.rib ?? "",
      "me.email": profile.email || ownerEmail,
      "me.phone": profile.phone ?? "",
      "me.website": profile.website ?? "",
      // Your bank fields first, then any other payment info.
      "me.paymentDetails":
        [bankLines(profile, language).map((r) => `${r.label} ${r.value}`).join(", "), profile.paymentDetails].filter(Boolean).join(" · ") ||
        (fr ? "virement bancaire" : "bank transfer"),
    },
    // An empty pricing table starts with one line for the whole project at the budget.
    pricing:
      deal.budgetMax ?? deal.budgetMin
        ? [{ description: deal.title, quantity: 1, unitPrice: (deal.budgetMax ?? deal.budgetMin)! }]
        : undefined,
    blocks: {
      "project.description": paragraphs(deal.description),
      "project.idea": paragraphs(deal.idea),
      milestones: schedule,
    },
  };
}

/** The {{invoice.…}} values of an invoice template (P4.2), from the invoice itself. */
export function invoiceVariables({
  invoice,
  paid,
  previous = [],
}: {
  invoice: Pick<Invoice, "kind" | "number" | "issueDate" | "dueDate" | "currency" | "total" | "projectTotal" | "language">;
  paid: number;
  previous?: PriorInvoice[];
}): Record<string, string> {
  const sum = summarizeInvoice({ kind: invoice.kind, total: invoice.total, projectTotal: invoice.projectTotal, paid, previous });
  return {
    "invoice.title": invoiceTitle(sum.kind, invoice.language),
    "invoice.number": invoice.number,
    "invoice.issueDate": longDate(invoice.issueDate, invoice.language),
    "invoice.dueDate": invoice.dueDate ? longDate(invoice.dueDate, invoice.language) : "",
    "invoice.total": invoiceMoney(sum.total, invoice.currency),
    "invoice.balance": invoiceMoney(sum.balance, invoice.currency),
  };
}
