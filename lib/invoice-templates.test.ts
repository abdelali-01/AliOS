// Invoice templates (P4.2): each workspace edits its own invoice template; the
// next PDF of that workspace uses it, other workspaces keep theirs, and an
// invoice already sent keeps the template it was sent with.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { TenantScope } from "./scope";
import type { RichDoc } from "./db/schema";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

let A: TenantScope;
let B: TenantScope;
let dealA = "";

before(async () => {
  const { db, schema } = await import("./db");
  const { createTeamWorkspace } = await import("./team");
  const { createLead } = await import("./ops/deals");
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email: "owner@invoice.test", name: "Owner", passwordHash: "x" }).returning();
  A = { workspaceId: await createTeamWorkspace(u.id, "Atlas"), userId: u.id, role: "owner" };
  B = { workspaceId: await createTeamWorkspace(u.id, "Baraka"), userId: u.id, role: "owner" };
  dealA = (await createLead(A, { title: "Riad website", contactName: "Karim", currency: "DZD" })).id;
});

const types = (doc: RichDoc) => ((doc.content ?? []) as { type: string }[]).map((n) => n.type);
// The default ends with an empty line to write on, which draws nothing.
const DEFAULT_ORDER = ["invoiceHeader", "invoiceParties", "invoiceLines", "invoiceTotals", "invoicePayment", "invoiceNotes", "paragraph"];

/** What Ali does in the editor: a thank-you line with the invoice number, and the notes moved to the top. */
const edited = async (): Promise<RichDoc> => {
  const { doc, p, invoiceBlock } = await import("./rich-text");
  return doc(
    invoiceBlock("invoiceHeader"),
    invoiceBlock("invoiceNotes"),
    invoiceBlock("invoiceParties"),
    invoiceBlock("invoiceLines"),
    invoiceBlock("invoiceTotals"),
    p("Merci pour votre confiance. Référence à rappeler : {{invoice.number}}."),
  );
};

async function frTemplate(scope: TenantScope) {
  const { listInvoiceTemplates } = await import("./invoice-templates");
  return (await listInvoiceTemplates(scope)).find((t) => t.language === "fr")!;
}

describe("invoice templates", () => {
  test("each workspace gets one invoice template per language, apart from document templates", async () => {
    const { listInvoiceTemplates } = await import("./invoice-templates");
    const { listTemplates } = await import("./data-docs");
    for (const scope of [A, B]) {
      const list = await listInvoiceTemplates(scope);
      assert.deepEqual(list.map((t) => t.language), ["en", "fr"]);
      assert.deepEqual(types(list[1].content), DEFAULT_ORDER, "the default is today's layout, section by section");
    }
    // Listing again doesn't add more.
    assert.equal((await listInvoiceTemplates(A)).length, 2);
    // Documents are never written from an invoice template.
    assert.ok((await listTemplates(A)).every((t) => t.kind !== "invoice"));
  });

  test("a template without invoice lines or totals is refused", async () => {
    const { checkInvoiceTemplate } = await import("./invoice-templates");
    const { doc, p, invoiceBlock } = await import("./rich-text");
    assert.throws(() => checkInvoiceTemplate(doc(invoiceBlock("invoiceHeader"), p("x"))), /“Invoice lines” and “Totals” blocks/);
    assert.throws(() => checkInvoiceTemplate(doc(invoiceBlock("invoiceLines"))), /“Totals” block/);
    const good = await edited();
    assert.doesNotThrow(() => checkInvoiceTemplate(good));
  });

  test("an edited template is used for the workspace's next PDF only", async () => {
    const { db, schema } = await import("./db");
    const { currentInvoiceTemplate, templateForInvoice } = await import("./invoice-templates");
    const tpl = await frTemplate(A);
    await (await db(A)).update(schema.templates).set({ content: await edited() }).where(and(eq(schema.templates.id, tpl.id), eq(schema.templates.workspaceId, A.workspaceId)));

    // A's next French invoice (a draft) is drawn with the edit…
    const draft = { status: "draft", language: "fr", template: null };
    assert.deepEqual(types(await templateForInvoice(A, draft)), [...types(await edited())]);
    // …A's English invoices and every invoice of B are not.
    assert.deepEqual(types(await currentInvoiceTemplate(A, "en")), DEFAULT_ORDER);
    assert.deepEqual(types(await templateForInvoice(B, draft)), DEFAULT_ORDER);
  });

  test("the PDF follows the template: its order, its text, and the invoice's values in it", async () => {
    const { fillDocument, invoiceTemplateParts, plainText } = await import("./rich-text");
    const { invoiceVariables } = await import("./fill");
    const { currentInvoiceTemplate } = await import("./invoice-templates");
    const template = await currentInvoiceTemplate(A, "fr");
    const vars = { text: invoiceVariables({ invoice: { kind: "deposit", number: "AOS-2026-014", issueDate: "2026-11-02", dueDate: null, currency: "DZD", total: 36000, projectTotal: 120000, language: "fr" }, paid: 0 }), blocks: {} };
    const parts = invoiceTemplateParts(fillDocument(template, vars));
    // What lib/pdf/invoice-pdf.tsx draws, in this order.
    assert.deepEqual(parts.map((p) => p.block ?? "text"), ["invoiceHeader", "invoiceNotes", "invoiceParties", "invoiceLines", "invoiceTotals", "text"]);
    assert.equal(plainText(parts[5].doc!), "Merci pour votre confiance. Référence à rappeler : AOS-2026-014.");
    assert.equal(vars.text["invoice.title"], "Facture d'acompte");
    // The default draws exactly the six sections: its trailing empty line adds nothing.
    const { defaultInvoiceTemplate } = await import("./invoice-templates");
    assert.deepEqual(invoiceTemplateParts(defaultInvoiceTemplate("fr")).map((p) => p.block ?? "text"), DEFAULT_ORDER.slice(0, 6));
  });

  test("sending freezes the template; editing it later leaves sent invoices as issued", async () => {
    const { db, schema } = await import("./db");
    const { templateOnStatusChange, templateForInvoice, currentInvoiceTemplate } = await import("./invoice-templates");
    const { doc, invoiceBlock, p } = await import("./rich-text");

    const frozen = await templateOnStatusChange(A, { status: "draft", language: "fr" }, "sent");
    assert.deepEqual(frozen, await currentInvoiceTemplate(A, "fr"));
    const [inv] = await (await db(A))
      .insert(schema.invoices)
      .values({ workspaceId: A.workspaceId, ownerId: A.userId, dealId: dealA, number: "AOS-2026-014", issueDate: "2026-11-02", currency: "DZD", lines: [{ description: "Acompte", quantity: 1, unitPrice: 36000 }], total: 36000, status: "sent", language: "fr", template: frozen! })
      .returning();

    // The template changes again after it was sent.
    const tpl = await frTemplate(A);
    await (await db(A)).update(schema.templates).set({ content: doc(p("Nouvelle version"), invoiceBlock("invoiceLines"), invoiceBlock("invoiceTotals")) }).where(and(eq(schema.templates.id, tpl.id), eq(schema.templates.workspaceId, A.workspaceId)));
    assert.deepEqual(types(await templateForInvoice(A, inv)), types(await edited()), "the sent invoice keeps its template");
    assert.deepEqual(types(await templateForInvoice(A, { ...inv, status: "draft", template: null })), ["paragraph", "invoiceLines", "invoiceTotals"], "a draft follows the new one");

    // Back to draft unfreezes; void or paid keeps it; sent before templates existed draws the default.
    assert.equal(await templateOnStatusChange(A, inv, "draft"), null);
    assert.equal(await templateOnStatusChange(A, inv, "void"), undefined);
    assert.deepEqual(types(await templateForInvoice(A, { status: "sent", language: "fr", template: null })), DEFAULT_ORDER);
  });

  test("an invoice template can't be used for documents, and resets to the default", async () => {
    const { getDocumentTemplate } = await import("./data-docs");
    const { createDocument } = await import("./ops/documents");
    const { resetInvoiceTemplate, currentInvoiceTemplate } = await import("./invoice-templates");
    const { doc, p } = await import("./rich-text");
    const tpl = await frTemplate(A);
    assert.equal(await getDocumentTemplate(A, tpl.id), undefined);
    await assert.rejects(() => createDocument(A, { dealId: dealA, templateId: tpl.id, kind: "proposal", language: "fr", title: "x", content: doc(p("x")) }), /Template not found/);

    await resetInvoiceTemplate(A, tpl.id);
    assert.deepEqual(types(await currentInvoiceTemplate(A, "fr")), DEFAULT_ORDER);
    // B can't reach A's template.
    await assert.rejects(() => resetInvoiceTemplate(B, tpl.id), /no longer exists/);
  });
});
