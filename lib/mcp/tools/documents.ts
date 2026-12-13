import "server-only";
import type { TenantScope } from "../../scope";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db";
import { buildVariables, getDocument, getSettings, getDocumentTemplate, listTemplates } from "../../data-docs";
import { getDealMoney } from "../../data-money";
import { todayISO } from "../../dates";
import { fillDocument } from "../../rich-text";
import { docToMarkdown, markdownToDoc } from "../../markdown";
import { TEMPLATE_KINDS } from "../../default-templates";
import { documentHref } from "../../routes";
import { ownedDeal } from "../../ops/deals";
import * as ops from "../../ops/documents";
import { ADD, CHARACTER_LIMIT, EDIT, READ, UNDO_HINT, auditor, link, text, uuid, type McpContext } from "../shared";

const KINDS = Object.keys(TEMPLATE_KINDS) as [string, ...string[]];

async function ownerOf(scope: TenantScope) {
  const d = await db(scope);
  const user = await d.query.users.findFirst({ where: eq(schema.users.id, scope.userId), columns: { name: true, email: true } });
  if (!user) throw new Error("The account behind this token no longer exists.");
  return user;
}

/** A document as Markdown with its status, or null when it isn't the owner's. */
export async function documentMarkdown(scope: TenantScope, documentId: string) {
  const found = await getDocument(scope, documentId);
  if (!found) return null;
  const { document } = found;
  return {
    title: document.title,
    url: link(documentHref(document.dealId, document.id)),
    markdown: `# ${document.title}\nStatus: ${document.status}. Version ${document.version}. Language: ${document.language}.\n\n${docToMarkdown(document.content)}`.slice(0, CHARACTER_LIMIT),
  };
}

export function registerDocumentTools(server: McpServer, ctx: McpContext) {
  const { scope } = ctx;
  const can = (s: string) => ctx.scopes.includes(s as never);

  server.registerTool(
    "alios_list_templates",
    {
      title: "List document templates",
      description: "List the proposal, contract and cahier des charges templates (French and English). Use alios_get_template to read one.",
      inputSchema: z.strictObject({ kind: z.enum(KINDS).optional(), language: z.enum(["fr", "en"]).optional() }),
      annotations: READ,
    },
    async ({ kind, language }) => {
      const all = (await listTemplates(scope)).filter((t) => (!kind || t.kind === kind) && (!language || t.language === language));
      if (!all.length) return text("No templates match. Call without filters to see them all.");
      return text(["# Templates", ...all.map((t) => `- ${t.name} (${t.id}): ${t.kind}, ${t.language}`)].join("\n"));
    },
  );

  server.registerTool(
    "alios_get_template",
    {
      title: "Get a template",
      description: `Read a template as Markdown. With lead_id, its {{placeholders}} are filled from that lead (client, budget, deadline, payment milestones, your business details), which is the best starting point for a client document.

Then adapt the text to the lead and save it with alios_create_document.`,
      inputSchema: z.strictObject({ template_id: uuid(), lead_id: uuid().optional() }),
      annotations: READ,
    },
    async ({ template_id, lead_id }) => {
      const template = await getDocumentTemplate(scope, template_id);
      if (!template) throw new Error("Template not found. Use alios_list_templates for ids.");
      if (!lead_id) return text(`# Template: ${template.name} (${template.kind}, ${template.language})\n\n${docToMarkdown(template.content)}`);
      const deal = await ownedDeal(scope, lead_id);
      const [profile, owner, money] = await Promise.all([getSettings(scope), ownerOf(scope), getDealMoney(scope, deal.id, todayISO())]);
      const filled = fillDocument(
        template.content,
        buildVariables({ deal, profile, ownerName: owner.name, ownerEmail: owner.email, milestones: money.milestones, language: template.language, today: todayISO() }),
      );
      return text(`# ${template.name}, filled for ${deal.title}\n\n${docToMarkdown(filled)}`);
    },
  );

  server.registerTool(
    "alios_get_document",
    {
      title: "Get a document",
      description: "Read a document as Markdown, with its status and version. Document ids come from alios_get_lead. Pass the version to alios_update_document as expected_version.",
      inputSchema: z.strictObject({ document_id: uuid() }),
      annotations: READ,
    },
    async ({ document_id }) => {
      const found = await documentMarkdown(scope, document_id);
      if (!found) throw new Error("Document not found. Use alios_get_lead to list a lead's documents.");
      return text(found.markdown);
    },
  );

  if (!can("write")) return;

  server.registerTool(
    "alios_create_document",
    {
      title: "Create a document",
      description: `Save a new document (proposal, contract, cahier des charges or other) on a lead, from Markdown. It's created as a draft with version 1; the user reviews it in AliOS and exports it as a PDF.

Supported Markdown: # headings, paragraphs, - and 1. lists, > quotes, ---, **bold**, *italic*, \`code\`, [links](https://…).`,
      inputSchema: z.strictObject({
        lead_id: uuid(),
        title: z.string().min(1).max(200).describe("e.g. 'Proposition commerciale: Restaurant website'"),
        kind: z.enum(KINDS).describe("proposal, contract, cahier or other"),
        language: z.enum(["fr", "en"]),
        markdown: z.string().min(1).max(60_000),
        template_id: uuid().optional().describe("The template it was based on, if any"),
      }),
      annotations: ADD,
    },
    async ({ lead_id, title, kind, language, markdown, template_id }) => {
      const { deal, document } = await ops.createDocument(
        scope,
        { dealId: lead_id, templateId: template_id ?? null, kind, language, title, content: markdownToDoc(markdown) },
        `Document drafted with ${ctx.clientLabel}: ${title}`,
      );
      await auditor(ctx, "alios_create_document").created("document", { id: document.id, title, dealId: deal.id }, `Drafted "${title}"`);
      return text(`Saved "${title}" as a draft on ${deal.title} (document ${document.id}). Open it in AliOS (Documents) to review it and export the PDF.`);
    },
  );

  server.registerTool(
    "alios_update_document",
    {
      title: "Update a document",
      description: `Replace a document's content with new Markdown, saved as a new version (earlier versions stay restorable in AliOS). Read it first with alios_get_document.

Pass expected_version (the version you read) so an edit made in AliOS meanwhile isn't overwritten.`,
      inputSchema: z.strictObject({
        document_id: uuid(),
        markdown: z.string().min(1).max(60_000),
        title: z.string().min(1).max(200).optional(),
        expected_version: z.number().int().min(1).optional(),
      }),
      annotations: EDIT,
    },
    async ({ document_id, markdown, title, expected_version }) => {
      const found = await getDocument(scope, document_id);
      if (!found) throw new Error("Document not found.");
      const { before, version } = await ops.saveDocumentVersion(
        scope,
        document_id,
        { title: title ?? found.document.title, content: markdownToDoc(markdown) },
        expected_version,
      );
      if (version === before.version) return text("No change: the document already says that.");
      await auditor(ctx, "alios_update_document").updated("document", before.id, before, `Revised "${title ?? before.title}" (version ${version})`);
      return text(`Saved "${title ?? before.title}" as version ${version}. ${UNDO_HINT}`);
    },
  );
}
