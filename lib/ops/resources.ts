import "server-only";
import type { TenantScope } from "../scope";
import { and, asc, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { RESOURCE_KIND_VALUES } from "../content";
import { OpError } from "./errors";

// Lead magnets: what a call to action hands out. Shared by the server actions and the MCP tools.

const { contentResources, contentCtas, contentPieces, deals, attachments } = schema;

const optional = z
  .string()
  .trim()
  .max(2000)
  .nullish()
  .transform((v) => v || null);

export const resourceInput = z.object({
  title: z.string().trim().min(1, "Give it a name.").max(200),
  kind: z.enum(RESOURCE_KIND_VALUES).default("link"),
  url: optional.refine((v) => !v || /^https?:\/\//.test(v), "The link must start with https://"),
  description: optional,
});
export type ResourceInput = z.input<typeof resourceInput>;

export async function getResource(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const d = await db(scope);
  return d.query.contentResources.findFirst({ where: and(eq(contentResources.id, id), eq(contentResources.workspaceId, scope.workspaceId)) });
}

async function owned(scope: TenantScope, id: string) {
  const r = await getResource(scope, id);
  if (!r) throw new OpError("That lead magnet no longer exists.");
  return r;
}

export async function createResource(scope: TenantScope, raw: ResourceInput) {
  const parsed = resourceInput.safeParse(raw);
  if (!parsed.success) throw new OpError(parsed.error.issues[0].message);
  const d = await db(scope);
  const [row] = await d.insert(contentResources).values({ ...parsed.data, workspaceId: scope.workspaceId, ownerId: scope.userId }).returning();
  return row;
}

export async function updateResource(scope: TenantScope, id: string, raw: ResourceInput) {
  const before = await owned(scope, id);
  const parsed = resourceInput.safeParse(raw);
  if (!parsed.success) throw new OpError(parsed.error.issues[0].message);
  const d = await db(scope);
  const [row] = await d.update(contentResources).set({ ...parsed.data, updatedAt: new Date() }).where(and(eq(contentResources.id, id), eq(contentResources.workspaceId, scope.workspaceId))).returning();
  return { before, after: row };
}

/** Archived lead magnets leave the pickers; CTAs that use them keep them. */
export async function setResourceArchived(scope: TenantScope, id: string, archived: boolean) {
  await owned(scope, id);
  const d = await db(scope);
  await d.update(contentResources).set({ archivedAt: archived ? new Date() : null, updatedAt: new Date() }).where(and(eq(contentResources.id, id), eq(contentResources.workspaceId, scope.workspaceId)));
}

export async function deleteResource(scope: TenantScope, id: string) {
  const r = await owned(scope, id);
  const d = await db(scope);
  await d.delete(contentResources).where(and(eq(contentResources.id, r.id), eq(contentResources.workspaceId, scope.workspaceId)));
  return r;
}

export type ResourceRow = Awaited<ReturnType<typeof listResources>>[number];

/** Every lead magnet with the posts that point to it, the leads those posts brought, and its files. */
export async function listResources(scope: TenantScope, { archived = false }: { archived?: boolean } = {}) {
  const d = await db(scope);
  const rows = await d
    .select()
    .from(contentResources)
    .where(and(eq(contentResources.workspaceId, scope.workspaceId), archived ? undefined : isNull(contentResources.archivedAt)))
    .orderBy(asc(contentResources.archivedAt), desc(contentResources.updatedAt));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [uses, files] = await Promise.all([
    d
      .select({ resourceId: contentCtas.resourceId, pieceId: contentPieces.id, title: contentPieces.title, status: contentPieces.status, keyword: contentCtas.keyword })
      .from(contentCtas)
      .innerJoin(contentPieces, eq(contentPieces.id, contentCtas.pieceId))
      .where(and(eq(contentPieces.workspaceId, scope.workspaceId), inArray(contentCtas.resourceId, ids))),
    d
      .select({ resourceId: attachments.resourceId, n: count() })
      .from(attachments)
      .where(and(eq(attachments.workspaceId, scope.workspaceId), inArray(attachments.resourceId, ids), isNull(attachments.deletedAt)))
      .groupBy(attachments.resourceId),
  ]);
  const pieceIds = [...new Set(uses.map((u) => u.pieceId))];
  const leads = pieceIds.length
    ? await d
        .select({ pieceId: deals.contentPieceId, n: count() })
        .from(deals)
        .where(and(eq(deals.workspaceId, scope.workspaceId), inArray(deals.contentPieceId, pieceIds)))
        .groupBy(deals.contentPieceId)
    : [];
  const leadsOf = new Map(leads.map((l) => [l.pieceId, Number(l.n)]));
  return rows.map((r) => {
    const own = uses.filter((u) => u.resourceId === r.id);
    const pieces = [...new Map(own.map((u) => [u.pieceId, { id: u.pieceId, title: u.title, status: u.status }])).values()];
    return {
      ...r,
      pieces,
      keywords: [...new Set(own.map((u) => u.keyword).filter((k): k is string => !!k))],
      leads: pieces.reduce((s, p) => s + (leadsOf.get(p.id) ?? 0), 0),
      files: Number(files.find((f) => f.resourceId === r.id)?.n ?? 0),
    };
  });
}

/** For pickers: live lead magnets, newest first. */
export async function resourceOptions(scope: TenantScope) {
  const d = await db(scope);
  return d
    .select({ id: contentResources.id, title: contentResources.title, kind: contentResources.kind, url: contentResources.url })
    .from(contentResources)
    .where(and(eq(contentResources.workspaceId, scope.workspaceId), isNull(contentResources.archivedAt)))
    .orderBy(desc(contentResources.updatedAt));
}
