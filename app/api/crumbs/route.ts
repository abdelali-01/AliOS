import { requireWorkspace } from "@/lib/auth";
import { getDeal } from "@/lib/data";
import { getProject } from "@/lib/data-projects";
import { getClient } from "@/lib/data-clients";
import { getDocument, getTemplate } from "@/lib/data-docs";
import { getInvoice } from "@/lib/data-money";
import { getPiece } from "@/lib/data-content";
import { todayISO } from "@/lib/dates";
import { section, staticTrail, templatesCrumb, type Crumb } from "@/lib/crumbs-shared";

// Full breadcrumb trail for a path, with record titles. Owner-scoped like every query.
export async function GET(request: Request) {
  const { scope } = await requireWorkspace();
  const path = new URL(request.url).searchParams.get("path") ?? "/";
  const [head, a, b, c] = path.split("/").filter(Boolean);
  let trail: Crumb[] = staticTrail(path).trail;

  if (head === "clients" && a) {
    const client = await getClient(scope, a);
    if (client) trail = [section("clients"), { label: client.name, href: `/clients/${client.id}` }];
  } else if (head === "leads" && a && a !== "new") {
    const deal = await getDeal(scope, a);
    if (deal) {
      // The trail follows the URL, like the sidebar: a lead is always under Pipeline.
      trail = [section("pipeline"), { label: deal.title, href: `/leads/${deal.id}` }];
      if (b === "documents" && c) {
        const found = await getDocument(scope, c);
        if (found?.document.dealId === deal.id) trail.push({ label: found.document.title, href: `/leads/${deal.id}/documents/${c}` });
      }
    }
  } else if (head === "projects" && a) {
    const project = await getProject(scope, a);
    // Always under Projects; the client shows as a link in the page header instead.
    if (project) trail = [section("projects"), { label: project.name, href: `/projects/${project.id}` }];
  } else if (head === "money" && a === "invoices" && b) {
    const found = await getInvoice(scope, b, todayISO());
    if (found) trail = [section("money"), { label: `Invoice ${found.invoice.number}`, href: `/money/invoices/${b}` }];
  } else if (head === "content" && a && a !== "import") {
    const found = await getPiece(scope, a);
    if (found) trail = [section("content"), { label: found.piece.title, href: `/content/${a}` }];
  } else if (head === "documents" && a === "templates" && b && b !== "new") {
    const template = await getTemplate(scope, b);
    if (template) trail = [section("documents"), templatesCrumb, { label: template.name, href: `/documents/templates/${b}` }];
  }

  return Response.json({ trail }, { headers: { "Cache-Control": "private, no-store" } });
}
