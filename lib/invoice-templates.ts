import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import type { RichDoc } from "./db/schema";
import type { TenantScope } from "./scope";
import { DEFAULT_INVOICE_TEMPLATES, INVOICE_KIND } from "./default-templates";
import { INVOICE_BLOCK_LABELS, missingInvoiceBlocks } from "./blocks";
import { OpError } from "./ops/errors";

// Invoice templates (P4.2). Each workspace has exactly one per language, kept
// in `templates` with kind "invoice". Its content is rich text whose smart
// blocks are the invoice's sections (lib/blocks.ts); lib/pdf/invoice-pdf.tsx
// draws an invoice from it. A draft follows the current template; sending an
// invoice freezes the template on it (invoices.template), so what was issued
// never changes when the template is edited later.

const { templates } = schema;
export type InvoiceLanguage = "fr" | "en";
const lang = (language: string): InvoiceLanguage => (language === "en" ? "en" : "fr");

/** The built-in template, for a language. Also what invoices sent before P4.2 were drawn with. */
export function defaultInvoiceTemplate(language: string): RichDoc {
  return DEFAULT_INVOICE_TEMPLATES.find((t) => t.language === lang(language))!.content;
}

/** Gives the workspace its invoice templates, once per language. */
export async function ensureInvoiceTemplates(scope: TenantScope) {
  const d = await db(scope);
  const have = await d
    .select({ language: templates.language })
    .from(templates)
    .where(and(eq(templates.workspaceId, scope.workspaceId), eq(templates.kind, INVOICE_KIND)));
  const missing = DEFAULT_INVOICE_TEMPLATES.filter((t) => !have.some((h) => h.language === t.language));
  if (missing.length) await d.insert(templates).values(missing.map((t) => ({ ...t, workspaceId: scope.workspaceId, ownerId: scope.userId })));
}

/** The workspace's invoice templates, French first. */
export async function listInvoiceTemplates(scope: TenantScope) {
  await ensureInvoiceTemplates(scope);
  const d = await db(scope);
  return d
    .select()
    .from(templates)
    .where(and(eq(templates.workspaceId, scope.workspaceId), eq(templates.kind, INVOICE_KIND)))
    .orderBy(asc(templates.language), asc(templates.createdAt));
}

/** What a draft invoice in this language is drawn with now. */
export async function currentInvoiceTemplate(scope: TenantScope, language: string): Promise<RichDoc> {
  const d = await db(scope);
  const [row] = await d
    .select({ content: templates.content })
    .from(templates)
    .where(and(eq(templates.workspaceId, scope.workspaceId), eq(templates.kind, INVOICE_KIND), eq(templates.language, lang(language))))
    .orderBy(asc(templates.createdAt))
    .limit(1);
  return row?.content ?? defaultInvoiceTemplate(language);
}

/**
 * The template an invoice's PDF uses: the one frozen on it when it was sent;
 * for a draft, the workspace's current one; for one sent before templates
 * existed, the built-in layout it was issued with.
 */
export async function templateForInvoice(scope: TenantScope, invoice: { status: string; language: string; template: RichDoc | null }) {
  if (invoice.template) return invoice.template;
  if (invoice.status === "draft") return currentInvoiceTemplate(scope, invoice.language);
  return defaultInvoiceTemplate(invoice.language);
}

/** Refuses an invoice template that lost a section an invoice can't do without. */
export function checkInvoiceTemplate(content: RichDoc) {
  const missing = missingInvoiceBlocks(content as { content?: { type?: string }[] });
  if (missing.length) {
    throw new OpError(`An invoice template needs the ${missing.map((b) => `“${INVOICE_BLOCK_LABELS[b].title}”`).join(" and ")} block${missing.length > 1 ? "s" : ""}. Insert ${missing.length > 1 ? "them" : "it"} from the panel.`);
  }
}

/** Puts a language's invoice template back to the built-in one. */
export async function resetInvoiceTemplate(scope: TenantScope, id: string) {
  const d = await db(scope);
  const [row] = await d.select().from(templates).where(and(eq(templates.id, id), eq(templates.workspaceId, scope.workspaceId), eq(templates.kind, INVOICE_KIND)));
  if (!row) throw new OpError("That invoice template no longer exists.");
  const seed = DEFAULT_INVOICE_TEMPLATES.find((t) => t.language === lang(row.language))!;
  await d
    .update(templates)
    .set({ name: seed.name, content: seed.content, updatedAt: new Date() })
    .where(and(eq(templates.id, row.id), eq(templates.workspaceId, scope.workspaceId)));
}

/**
 * What an invoice's frozen template becomes when its status changes: leaving
 * draft freezes the current template on it; back to draft clears it, so it
 * follows the template again; any other move keeps what it has (undefined).
 */
export async function templateOnStatusChange(scope: TenantScope, invoice: { status: string; language: string }, next: string): Promise<RichDoc | null | undefined> {
  if (next === "draft") return null;
  if (invoice.status === "draft") return currentInvoiceTemplate(scope, invoice.language);
  return undefined;
}
