import type { NextRequest } from "next/server";
import { requireWorkspace } from "@/lib/auth";
import { getInvoice } from "@/lib/data-money";
import { todayISO } from "@/lib/dates";
import { invoiceTitle } from "@/lib/invoice-totals";
import { invoicePdfElement } from "@/lib/pdf/invoice-element";
import { pdfFilename, pdfResponse } from "@/lib/pdf/load";

// The invoice as a real PDF, drawn with its template. ?download=1 saves it instead of showing it.
export async function GET(request: NextRequest, ctx: RouteContext<"/api/pdf/invoices/[id]">) {
  const { user, scope } = await requireWorkspace();
  const { id } = await ctx.params;
  const found = await getInvoice(scope, id, todayISO());
  if (!found) return new Response("Not found", { status: 404 });
  const { invoice, deal } = found;
  const element = await invoicePdfElement(user, scope, found);
  const filename = pdfFilename(invoiceTitle(invoice.kind, invoice.language), invoice.number, deal.company ?? deal.contactName);
  return pdfResponse(element, filename, request.nextUrl.searchParams.has("download"));
}
