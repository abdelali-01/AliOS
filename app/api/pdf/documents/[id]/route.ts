import { createElement } from "react";
import type { NextRequest } from "next/server";
import { requireWorkspace } from "@/lib/auth";
import { getDeal } from "@/lib/data";
import { getDocument } from "@/lib/data-docs";
import { DocumentPdf } from "@/lib/pdf/document-pdf";
import { pdfContext, pdfFilename, pdfResponse } from "@/lib/pdf/load";

// The document as a real PDF. ?download=1 saves it instead of showing it.
export async function GET(request: NextRequest, ctx: RouteContext<"/api/pdf/documents/[id]">) {
  const { user, scope } = await requireWorkspace();
  const { id } = await ctx.params;
  const found = await getDocument(scope, id);
  if (!found) return new Response("Not found", { status: 404 });
  const { document } = found;
  const deal = (await getDeal(scope, document.dealId)) ?? null;
  const context = await pdfContext(user, scope, deal, document.language);
  const element = createElement(DocumentPdf, {
    ctx: context,
    title: document.title,
    content: document.content,
    draft: document.status === "draft",
    version: document.version,
    date: document.updatedAt.toISOString().slice(0, 10),
  });
  const filename = pdfFilename(document.title, deal?.company ?? deal?.contactName, `v${document.version}`);
  return pdfResponse(element, filename, request.nextUrl.searchParams.has("download"));
}
