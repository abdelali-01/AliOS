import "server-only";
import type { TenantScope } from "../scope";
import { and, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { getDocument, getDocumentTemplate } from "../data-docs";
import { logActivity } from "../activity";
import type { Document } from "../db/schema";
import { ownedDeal } from "./deals";
import { OpError } from "./errors";
import type { IdeaFields } from "./content";

// Document and script operations shared by the server actions and the MCP tools.

const { documents, documentVersions, contentPieces, scriptVersions } = schema;

type NewDocument = { dealId: string; templateId: string | null; kind: string; language: string; title: string; content: Document["content"] };

/** Saves a new draft document, version 1, on a lead. */
export async function createDocument(scope: TenantScope, input: NewDocument, logBody?: string) {
  const deal = await ownedDeal(scope, input.dealId);
  if (input.templateId && !(await getDocumentTemplate(scope, input.templateId))) throw new OpError("Template not found.");
  const d = await db(scope);
  const doc = await d.transaction(async (tx) => {
    const [row] = await tx
      .insert(documents)
      .values({ workspaceId: scope.workspaceId, ownerId: scope.userId, dealId: deal.id, templateId: input.templateId, kind: input.kind, language: input.language, title: input.title, content: input.content })
      .returning();
    await tx.insert(documentVersions).values({ workspaceId: scope.workspaceId, documentId: row.id, version: 1, title: input.title, content: input.content });
    return row;
  });
  await logActivity(deal.id, "document", logBody ?? `Document drafted: ${input.title}`, scope.userId);
  return { deal, document: doc };
}

/**
 * Saves new content as the next version; earlier ones stay restorable. With
 * expectedVersion, refuses when someone saved in between. Returns the document as it was.
 */
export async function saveDocumentVersion(
  scope: TenantScope,
  id: string,
  next: { title: string; content: Document["content"] },
  expectedVersion?: number,
) {
  const found = await getDocument(scope, id);
  if (!found) throw new OpError("Document not found.");
  const { document } = found;
  if (expectedVersion !== undefined && expectedVersion !== document.version) {
    throw new OpError(`The document is at version ${document.version}, not ${expectedVersion}: it was saved since you read it. Read it again and reapply your changes.`);
  }
  const changed = next.title !== document.title || JSON.stringify(next.content) !== JSON.stringify(document.content);
  if (!changed) return { before: document, version: document.version };
  const version = document.version + 1;
  const d = await db(scope);
  await d.transaction(async (tx) => {
    await tx.update(documents).set({ ...next, version, updatedAt: new Date() }).where(and(eq(documents.id, document.id), eq(documents.workspaceId, scope.workspaceId)));
    await tx.insert(documentVersions).values({ workspaceId: scope.workspaceId, documentId: document.id, version, ...next });
  });
  return { before: document, version };
}

export async function getPieceRow(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const d = await db(scope);
  return d.query.contentPieces.findFirst({ where: and(eq(contentPieces.id, id), eq(contentPieces.workspaceId, scope.workspaceId)) });
}

export async function addIdea(
  scope: TenantScope,
  values: { title: string; hook?: string | null; pillar?: string | null; format?: string } & IdeaFields,
) {
  const d = await db(scope);
  const [piece] = await d
    .insert(contentPieces)
    .values({ ...values, workspaceId: scope.workspaceId, ownerId: scope.userId })
    .returning();
  return piece;
}

type Script = { scriptHook: string | null; scriptBody: string | null; scriptCta: string | null };

/** Replaces a piece's script, keeping the old one as a version. An idea with a body becomes "scripted". Returns the piece as it was. */
export async function saveScript(scope: TenantScope, id: string, next: Script) {
  const piece = await getPieceRow(scope, id);
  if (!piece) throw new OpError("Content piece not found.");
  const changed = next.scriptHook !== piece.scriptHook || next.scriptBody !== piece.scriptBody || next.scriptCta !== piece.scriptCta;
  if (!changed) return piece;
  const d = await db(scope);
  if (piece.scriptHook || piece.scriptBody || piece.scriptCta) {
    await d.insert(scriptVersions).values({ workspaceId: scope.workspaceId, pieceId: piece.id, scriptHook: piece.scriptHook, scriptBody: piece.scriptBody, scriptCta: piece.scriptCta });
  }
  await d
    .update(contentPieces)
    .set({ ...next, status: piece.status === "idea" && next.scriptBody ? "scripted" : piece.status, updatedAt: new Date() })
    .where(and(eq(contentPieces.id, piece.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  return piece;
}
