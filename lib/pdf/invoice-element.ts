import "server-only";
import { createElement } from "react";
import type { CurrentUser } from "../auth";
import type { TenantScope } from "../scope";
import type { getInvoice } from "../data-money";
import { buildVariables, invoiceVariables } from "../fill";
import { templateForInvoice } from "../invoice-templates";
import { fillDocument } from "../rich-text";
import { InvoicePdf } from "./invoice-pdf";
import { pdfContext } from "./load";

type Found = NonNullable<Awaited<ReturnType<typeof getInvoice>>>;

/**
 * An invoice's PDF, drawn with its template (P4.2): the one frozen on it when
 * it was sent, or the workspace's current one for a draft. The template's
 * {{…}} are filled from the invoice, its lead and your profile.
 */
export async function invoicePdfElement(user: CurrentUser, scope: TenantScope, found: Found) {
  const { invoice, deal, paid, state, payments, previous } = found;
  const ctx = await pdfContext(user, scope, deal, invoice.language);
  const template = await templateForInvoice(scope, invoice);
  const vars = buildVariables({
    deal,
    profile: ctx.profile,
    ownerName: user.name,
    ownerEmail: user.email,
    milestones: ctx.milestones,
    language: invoice.language,
    today: invoice.issueDate,
  });
  vars.text = { ...vars.text, ...invoiceVariables({ invoice, paid, previous }) };
  return createElement(InvoicePdf, { ctx, invoice, paid, state, payments, previous, template: fillDocument(template, vars) });
}
