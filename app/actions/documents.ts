"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { and, desc, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { managerOrError, requireManager } from "@/lib/manager";
import { getDeal } from "@/lib/data";
import { buildVariables, getDocument, getDocumentTemplate, getSettings, getTemplate, isUuid } from "@/lib/data-docs";
import { DEFAULT_TEMPLATES, INVOICE_KIND, TEMPLATE_KINDS } from "@/lib/default-templates";
import { checkInvoiceTemplate, resetInvoiceTemplate } from "@/lib/invoice-templates";
import { asFormState } from "@/lib/ops/errors";
import { t } from "@/lib/i18n";
import { fillDocument } from "@/lib/rich-text";
import { freezeBlocks } from "@/lib/pdf/context";
import { pdfContext } from "@/lib/pdf/load";
import { logActivity } from "@/lib/activity";
import { todayISO } from "@/lib/dates";
import { leadHref } from "@/lib/routes";
import { saveDocumentVersion } from "@/lib/ops/documents";
import type { RichDoc } from "@/lib/db/schema";
import type { FormState } from "./auth";

const { templates, documents, documentVersions, milestones } = schema;

function parseDoc(raw: FormDataEntryValue | null): RichDoc | null {
  const text = String(raw ?? "");
  if (!text || text.length > 500_000) return null;
  try {
    const value = JSON.parse(text);
    return value?.type === "doc" && Array.isArray(value.content ?? []) ? value : null;
  } catch {
    return null;
  }
}

const templateFields = z.object({
  name: z.string().trim().min(1, "Give the template a name."),
  kind: z.enum(Object.keys(TEMPLATE_KINDS) as [string, ...string[]]),
  language: z.enum(["fr", "en"]),
});

/**
 * An invoice template (P4.2): only its name and content change, it keeps every
 * required section, and only owners and admins edit it, as with other money.
 */
async function saveInvoiceTemplate(formData: FormData, id: string): Promise<FormState> {
  const { workspace, scope } = await requireWorkspace();
  if (workspace.role !== "owner" && workspace.role !== "admin") return { error: t("team.notAllowed") };
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Give the template a name." };
  const content = parseDoc(formData.get("content"));
  if (!content) return { error: "The template content couldn't be read. Reload and try again." };
  const checked = await asFormState(async () => checkInvoiceTemplate(content));
  if ("error" in checked) return checked;
  const d = await db(scope);
  await d
    .update(templates)
    .set({ name: name.slice(0, 120), content, updatedAt: new Date() })
    .where(and(eq(templates.id, id), eq(templates.workspaceId, scope.workspaceId), eq(templates.kind, INVOICE_KIND)));
  refresh();
  return { ok: true };
}

export async function saveTemplate(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const { scope } = ctx;
  const existingId = String(formData.get("id") ?? "");
  if (existingId && (await getTemplate(scope, existingId))?.kind === INVOICE_KIND) return saveInvoiceTemplate(formData, existingId);
  const parsed = templateFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const content = parseDoc(formData.get("content"));
  if (!content) return { error: "The template content couldn't be read. Reload and try again." };

  const d = await db(scope);
  const id = String(formData.get("id") ?? "");
  if (id) {
    const updated = await d
      .update(templates)
      .set({ ...parsed.data, content, updatedAt: new Date() })
      .where(and(eq(templates.id, id), eq(templates.workspaceId, scope.workspaceId), ne(templates.kind, INVOICE_KIND)))
      .returning({ id: templates.id });
    if (!updated.length) return { error: "Template not found." };
    refresh();
    return { ok: true };
  }
  const [created] = await d
    .insert(templates)
    .values({ ...parsed.data, content, workspaceId: scope.workspaceId, ownerId: scope.userId })
    .returning({ id: templates.id });
  redirect(`/documents/templates/${created.id}`);
}

export async function duplicateTemplate(formData: FormData) {
  const { scope } = await requireManager();
  // An invoice template is never copied: a workspace has one per language.
  const source = await getDocumentTemplate(scope, String(formData.get("id") ?? ""));
  if (!source) return;
  const d = await db(scope);
  const [created] = await d
    .insert(templates)
    .values({
      workspaceId: scope.workspaceId, ownerId: scope.userId,
      kind: source.kind,
      language: source.language,
      name: `${source.name} (copy)`,
      content: source.content,
    })
    .returning({ id: templates.id });
  redirect(`/documents/templates/${created.id}`);
}

export async function deleteTemplate(formData: FormData) {
  const { scope } = await requireManager();
  const d = await db(scope);
  await d
    .delete(templates)
    // Invoice templates can be reset, never deleted.
    .where(and(eq(templates.id, String(formData.get("id"))), eq(templates.workspaceId, scope.workspaceId), ne(templates.kind, INVOICE_KIND)));
  redirect("/documents");
}

/** Puts an invoice template back to the built-in layout. Owners and admins. */
export async function resetInvoiceTemplateAction(formData: FormData) {
  const { scope } = await requireManager();
  await resetInvoiceTemplate(scope, String(formData.get("id") ?? ""));
  refresh();
}

export async function restoreDefaultTemplates() {
  const { scope } = await requireManager();
  const d = await db(scope);
  await d.insert(templates).values(DEFAULT_TEMPLATES.map((t) => ({ ...t, workspaceId: scope.workspaceId, ownerId: scope.userId })));
  refresh();
}

export async function createDocument(formData: FormData) {
  const { user, scope } = await requireWorkspace();
  const deal = await getDeal(scope, String(formData.get("dealId") ?? ""));
  if (!deal) throw new Error("Lead not found");
  const template = await getDocumentTemplate(scope, String(formData.get("templateId") ?? ""));
  if (!template) throw new Error("Template not found");

  const d = await db(scope);
  const [profile, ms] = await Promise.all([
    getSettings(scope),
    d.select().from(milestones).where(and(eq(milestones.dealId, deal.id), eq(milestones.workspaceId, scope.workspaceId))).orderBy(milestones.position, milestones.createdAt),
  ]);
  const content = fillDocument(
    template.content,
    buildVariables({
      deal,
      profile,
      ownerName: user.name,
      ownerEmail: user.email,
      milestones: ms,
      language: template.language,
      today: todayISO(),
    }),
  );
  const title = `${template.name}: ${deal.title}`;

  const id = await d.transaction(async (tx) => {
    const [doc] = await tx
      .insert(documents)
      .values({
        workspaceId: scope.workspaceId, ownerId: scope.userId,
        dealId: deal.id,
        templateId: template.id,
        kind: template.kind,
        language: template.language,
        title,
        content,
      })
      .returning({ id: documents.id });
    await tx.insert(documentVersions).values({ workspaceId: scope.workspaceId, documentId: doc.id, version: 1, title, content });
    return doc.id;
  });
  await logActivity(deal.id, "document", `Document created: ${title}`, scope.userId);
  redirect(`/leads/${deal.id}/documents/${id}`);
}

export async function saveDocument(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const found = await getDocument(scope, String(formData.get("id") ?? ""));
  if (!found) return { error: "Document not found." };
  const content = parseDoc(formData.get("content"));
  if (!content) return { error: "The document content couldn't be read. Reload and try again." };
  const title = String(formData.get("title") ?? "").trim() || found.document.title;
  await saveDocumentVersion(scope, found.document.id, { title, content });
  refresh();
  return { ok: true };
}

const STATUS_LABEL: Record<string, string> = {
  draft: "draft",
  sent: "sent",
  accepted: "accepted",
  signed: "signed",
  declined: "declined",
};

export async function setDocumentStatus(id: string, status: string) {
  const { user, scope } = await requireWorkspace();
  if (!STATUS_LABEL[status]) return;
  const found = await getDocument(scope, id);
  if (!found || found.document.status === status) return;
  const { document } = found;

  // Sending freezes the live blocks (parties, payment schedule) as a new version.
  let frozen: RichDoc | null = null;
  if (status === "sent") {
    const deal = (await getDeal(scope, document.dealId)) ?? null;
    frozen = freezeBlocks(document.content, await pdfContext(user, scope, deal, document.language));
  }

  const d = await db(scope);
  await d.transaction(async (tx) => {
    await tx
      .update(documents)
      .set({
        status,
        sentAt: status === "sent" ? new Date() : document.sentAt,
        updatedAt: new Date(),
        ...(frozen ? { content: frozen, version: document.version + 1 } : {}),
      })
      .where(and(eq(documents.id, id), eq(documents.workspaceId, scope.workspaceId)));
    if (frozen) {
      await tx.insert(documentVersions).values({ workspaceId: scope.workspaceId, documentId: id, version: document.version + 1, title: document.title, content: frozen });
    }
  });
  await logActivity(document.dealId, "document", `${document.title} marked ${STATUS_LABEL[status]}`, scope.userId);
  refresh();
}

export async function restoreVersion(formData: FormData) {
  const { scope } = await requireWorkspace();
  const found = await getDocument(scope, String(formData.get("id") ?? ""));
  const versionId = String(formData.get("versionId") ?? "");
  if (!found || !isUuid(versionId)) return;

  const d = await db(scope);
  const [snapshot] = await d
    .select()
    .from(documentVersions)
    .where(and(and(eq(documentVersions.id, versionId), eq(documentVersions.documentId, found.document.id)), eq(documentVersions.workspaceId, scope.workspaceId)))
    .orderBy(desc(documentVersions.version))
    .limit(1);
  if (!snapshot) return;

  const version = found.document.version + 1;
  await d.transaction(async (tx) => {
    await tx
      .update(documents)
      .set({ title: snapshot.title, content: snapshot.content, version, updatedAt: new Date() })
      .where(and(eq(documents.id, found.document.id), eq(documents.workspaceId, scope.workspaceId)));
    await tx.insert(documentVersions).values({
      workspaceId: scope.workspaceId,
      documentId: found.document.id,
      version,
      title: snapshot.title,
      content: snapshot.content,
    });
  });
  refresh();
}

export async function deleteDocument(formData: FormData) {
  const { scope } = await requireWorkspace();
  const found = await getDocument(scope, String(formData.get("id") ?? ""));
  if (!found) return;
  const d = await db(scope);
  await d.delete(documents).where(and(eq(documents.id, found.document.id), eq(documents.workspaceId, scope.workspaceId)));
  const deal = await getDeal(scope, found.document.dealId);
  redirect(deal ? leadHref(deal, "documents") : "/documents");
}
