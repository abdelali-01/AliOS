import { createElement } from "react";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { getDeal } from "@/lib/data";
import { buildVariables } from "@/lib/data-docs";
import type { RichDoc } from "@/lib/db/schema";
import { todayISO } from "@/lib/dates";
import { fillDocument } from "@/lib/rich-text";
import { sampleDeal, sampleInvoice, sampleMilestones } from "@/lib/sample-deal";
import { InvoicePdf } from "@/lib/pdf/invoice-pdf";
import { invoiceVariables } from "@/lib/fill";
import { DocumentPdf } from "@/lib/pdf/document-pdf";
import { pdfContext, pdfResponse } from "@/lib/pdf/load";

const body = z.object({
  content: z.object({ type: z.literal("doc"), content: z.array(z.unknown()).optional() }).passthrough(),
  language: z.enum(["fr", "en"]).default("fr"),
  title: z.string().max(300).default("Preview"),
  /** A deal to fill the template from; sample data when empty. */
  dealId: z.string().optional(),
  /** Templates still have {{…}} to fill; documents are already filled. */
  fill: z.boolean().default(true),
  draft: z.boolean().default(false),
  /** An invoice template (P4.2): drawn as a sample draft invoice on the deal. */
  invoice: z.boolean().default(false),
});

// The editor's live preview: renders unsaved content as the real PDF would.
export async function POST(request: Request) {
  const { user, scope } = await requireWorkspace();
  const raw = await request.text();
  if (raw.length > 600_000) return new Response("Too large", { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(raw || "{}");
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const parsed = body.safeParse(json);
  if (!parsed.success) return new Response("Bad request", { status: 400 });
  const { language, title, dealId, fill, draft, invoice } = parsed.data;

  const real = dealId ? await getDeal(scope, dealId) : undefined;
  const deal = real ?? sampleDeal(scope, language);
  const ctx = await pdfContext(user, scope, real ?? null, language);
  if (!real) Object.assign(ctx, { deal, milestones: sampleMilestones(deal.id, language) });

  let content = parsed.data.content as RichDoc;
  const sample = invoice ? sampleInvoice(deal, language, ctx.profile.invoicePrefix) : null;
  if (fill) {
    const vars = buildVariables({
      deal,
      profile: ctx.profile,
      ownerName: user.name,
      ownerEmail: user.email,
      milestones: ctx.milestones,
      language,
      today: todayISO(),
    });
    if (sample) vars.text = { ...vars.text, ...invoiceVariables({ invoice: sample, paid: 0 }) };
    content = fillDocument(content, vars);
  }

  if (sample) {
    const element = createElement(InvoicePdf, { ctx, invoice: sample, paid: 0, state: "draft", template: content });
    return pdfResponse(element, "preview.pdf", false);
  }

  const element = createElement(DocumentPdf, { ctx, title, content, draft, date: todayISO() });
  return pdfResponse(element, "preview.pdf", false);
}
