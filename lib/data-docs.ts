import "server-only";
import type { TenantScope } from "./scope";
import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db, schema } from "./db";
import { perScope } from "./per-request";
import type { Settings } from "./db/schema";
import { DEFAULT_TEMPLATES, INVOICE_KIND } from "./default-templates";

const { settings, templates, documents, documentVersions } = schema;

export const DEFAULT_SETTINGS: Omit<Settings, "workspaceId" | "updatedAt"> = {
  businessName: null,
  legalName: null,
  tagline: null,
  address: null,
  legalStatus: null,
  nif: null,
  nis: null,
  rc: null,
  articleImposition: null,
  aeCard: null,
  legalIds: null,
  email: null,
  phone: null,
  website: null,
  bankName: null,
  rib: null,
  ccp: null,
  ccpKey: null,
  iban: null,
  swift: null,
  paymentDetails: null,
  invoiceFooter: null,
  taxMention: null,
  brandColor: "#4f46e5",
  invoicePrefix: "AOS",
  baseCurrency: "DZD",
  rates: { DZD: 1, EUR: 250, USD: 230 },
  templatesSeeded: false,
  processesSeeded: false,
  lastSweepAt: null,
  showPipelineData: false,
  workKind: null,
  workFields: [],
  workFieldOther: null,
  teamSize: null,
  signature: null,
  logo: null,
};

// One read per page render (lib/per-request.ts).
export const getSettings = perScope(async (scope: TenantScope) => {
  const d = await db(scope);
  const row = await d.query.settings.findFirst({ where: eq(settings.workspaceId, scope.workspaceId) });
  if (!row) return { ...DEFAULT_SETTINGS, workspaceId: scope.workspaceId, updatedAt: new Date() };
  // The first release defaulted to a different blue; follow the brand indigo.
  return row.brandColor === "#2443c9" ? { ...row, brandColor: DEFAULT_SETTINGS.brandColor } : row;
});

/** Gives a new account the default templates, once. */
export async function ensureTemplates(scope: TenantScope) {
  const s = await getSettings(scope);
  if (s.templatesSeeded) return;
  const d = await db(scope);
  await d.transaction(async (tx) => {
    await tx
      .insert(settings)
      .values({ workspaceId: scope.workspaceId, templatesSeeded: true })
      .onConflictDoUpdate({ target: settings.workspaceId, set: { templatesSeeded: true } });
    await tx.insert(templates).values(DEFAULT_TEMPLATES.map((t) => ({ ...t, workspaceId: scope.workspaceId, ownerId: scope.userId })));
  });
}

export async function listTemplates(scope: TenantScope) {
  await ensureTemplates(scope);
  const d = await db(scope);
  return d
    .select()
    .from(templates)
    // Document templates only: invoice templates are listed by lib/invoice-templates.ts.
    .where(and(eq(templates.workspaceId, scope.workspaceId), ne(templates.kind, INVOICE_KIND)))
    .orderBy(asc(templates.kind), asc(templates.language), asc(templates.name));
}

/** A template to write a document from: any but the invoice templates (P4.2), which only invoices use. */
export async function getDocumentTemplate(scope: TenantScope, id: string) {
  const t = await getTemplate(scope, id);
  return t && t.kind !== INVOICE_KIND ? t : undefined;
}

export async function getTemplate(scope: TenantScope, id: string) {
  if (!isUuid(id)) return undefined;
  const d = await db(scope);
  return d.query.templates.findFirst({
    where: and(eq(templates.id, id), eq(templates.workspaceId, scope.workspaceId)),
  });
}

export async function listDealDocuments(scope: TenantScope, dealId: string) {
  const d = await db(scope);
  return d
    .select()
    .from(documents)
    .where(and(eq(documents.workspaceId, scope.workspaceId), eq(documents.dealId, dealId)))
    .orderBy(desc(documents.updatedAt));
}

export async function getDocument(scope: TenantScope, id: string) {
  if (!isUuid(id)) return undefined;
  const d = await db(scope);
  const document = await d.query.documents.findFirst({
    where: and(eq(documents.id, id), eq(documents.workspaceId, scope.workspaceId)),
  });
  if (!document) return undefined;
  const versions = await d
    .select({ id: documentVersions.id, version: documentVersions.version, createdAt: documentVersions.createdAt })
    .from(documentVersions)
    .where(and(eq(documentVersions.documentId, id), eq(documentVersions.workspaceId, scope.workspaceId)))
    .orderBy(desc(documentVersions.version));
  return { document, versions };
}

export function isUuid(id: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export { buildVariables, longDate } from "./fill";

/** Every document across deals, newest first, with its deal. */
export async function listDocuments(scope: TenantScope) {
  const d = await db(scope);
  return d
    .select({
      id: documents.id,
      title: documents.title,
      kind: documents.kind,
      language: documents.language,
      status: documents.status,
      version: documents.version,
      sentAt: documents.sentAt,
      updatedAt: documents.updatedAt,
      dealId: documents.dealId,
      dealTitle: schema.deals.title,
    })
    .from(documents)
    .innerJoin(schema.deals, eq(documents.dealId, schema.deals.id))
    .where(eq(documents.workspaceId, scope.workspaceId))
    .orderBy(desc(documents.updatedAt));
}
