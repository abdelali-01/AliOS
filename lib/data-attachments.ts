import "server-only";
import type { TenantScope } from "./scope";
import { and, count, desc, eq, ilike, inArray, isNotNull, isNull, lt, or, sum } from "drizzle-orm";
import { db, schema } from "./db";
import type { Attachment } from "./db/schema";
import type { FileLabel, FileTarget } from "./files";

const { attachments, deals, projects, clients, contentPieces, contentResources } = schema;

const COLUMN = {
  deal: attachments.dealId,
  project: attachments.projectId,
  client: attachments.clientId,
  content: attachments.contentPieceId,
  resource: attachments.resourceId,
} as const;

/** A record's files, newest first. Deleted ones (waiting out their Undo) are left out. */
export async function listAttachments(scope: TenantScope, target: FileTarget) {
  const d = await db(scope);
  return d
    .select()
    .from(attachments)
    .where(and(eq(attachments.workspaceId, scope.workspaceId), eq(COLUMN[target.kind], target.id), isNull(attachments.deletedAt)))
    .orderBy(desc(attachments.createdAt));
}

export async function getAttachment(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const d = await db(scope);
  return d.query.attachments.findFirst({ where: and(eq(attachments.id, id), eq(attachments.workspaceId, scope.workspaceId)) });
}

/** Files shown under another record's name: a won lead's files on its project, a project's on its client. */
export type FileGroup = { key: string; title: string; href: string; files: Attachment[] };

async function filesOf(scope: TenantScope, column: (typeof COLUMN)[keyof typeof COLUMN], ids: string[]) {
  if (!ids.length) return [];
  const d = await db(scope);
  return d
    .select()
    .from(attachments)
    .where(and(eq(attachments.workspaceId, scope.workspaceId), inArray(column, ids), isNull(attachments.deletedAt)))
    .orderBy(desc(attachments.createdAt));
}

/** The leads that sold a project, each with its files. */
export async function leadFileGroups(scope: TenantScope, leads: { id: string; title: string }[]): Promise<FileGroup[]> {
  const rows = await filesOf(scope, attachments.dealId, leads.map((l) => l.id));
  return leads
    .map((l) => ({ key: l.id, title: `From the lead · ${l.title}`, href: `/leads/${l.id}?view=lead`, files: rows.filter((r) => r.dealId === l.id) }))
    .filter((g) => g.files.length > 0);
}

/** Every lead and project of a client, each with its files. */
export async function clientWorkFileGroups(scope: TenantScope, clientId: string): Promise<FileGroup[]> {
  const d = await db(scope);
  const [leadRows, projectRows] = await Promise.all([
    d.select({ id: deals.id, title: deals.title, projectId: deals.projectId }).from(deals).where(and(eq(deals.workspaceId, scope.workspaceId), eq(deals.clientId, clientId))),
    d.select({ id: projects.id, name: projects.name }).from(projects).where(and(eq(projects.workspaceId, scope.workspaceId), eq(projects.clientId, clientId))),
  ]);
  const [leadFiles, projectFiles] = await Promise.all([
    filesOf(scope, attachments.dealId, leadRows.map((l) => l.id)),
    filesOf(scope, attachments.projectId, projectRows.map((p) => p.id)),
  ]);
  const groups: FileGroup[] = [
    ...projectRows.map((p) => ({ key: p.id, title: p.name, href: `/projects/${p.id}?tab=documents`, files: projectFiles.filter((f) => f.projectId === p.id) })),
    ...leadRows.map((l) => ({
      key: l.id,
      title: l.title,
      // A won lead's files show on its project.
      href: l.projectId ? `/projects/${l.projectId}?tab=documents` : `/leads/${l.id}?tab=documents`,
      files: leadFiles.filter((f) => f.dealId === l.id),
    })),
  ];
  return groups.filter((g) => g.files.length > 0);
}

/** How many files a lead, project or client holds, for the "This also deletes…" lines. */
export async function countAttachments(scope: TenantScope, target: FileTarget) {
  const d = await db(scope);
  const [row] = await d
    .select({ n: count() })
    .from(attachments)
    .where(and(eq(attachments.workspaceId, scope.workspaceId), eq(COLUMN[target.kind], target.id), isNull(attachments.deletedAt)));
  return Number(row?.n ?? 0);
}

/** Every stored object of a record, deleted ones too, so it can be removed with it. */
export async function assetsOf(scope: TenantScope, target: FileTarget) {
  const d = await db(scope);
  return d
    .select({ workspaceId: attachments.workspaceId, location: attachments.location, key: attachments.key, thumbKey: attachments.thumbKey })
    .from(attachments)
    .where(and(eq(attachments.workspaceId, scope.workspaceId), eq(COLUMN[target.kind], target.id)));
}

export type FileRow = Attachment & { ownerTitle: string; ownerHref: string; ownerKind: FileTarget["kind"] };

/** All files, for the Documents page, with the record each belongs to. */
export async function listAllAttachments(scope: TenantScope, { label, q }: { label?: FileLabel; q?: string } = {}): Promise<FileRow[]> {
  const d = await db(scope);
  const term = q?.trim();
  const rows = await d
    .select({
      a: attachments,
      deal: deals.title,
      dealProject: deals.projectId,
      project: projects.name,
      client: clients.name,
      piece: contentPieces.title,
      resource: contentResources.title,
    })
    .from(attachments)
    .leftJoin(deals, eq(deals.id, attachments.dealId))
    .leftJoin(projects, eq(projects.id, attachments.projectId))
    .leftJoin(clients, eq(clients.id, attachments.clientId))
    .leftJoin(contentPieces, eq(contentPieces.id, attachments.contentPieceId))
    .leftJoin(contentResources, eq(contentResources.id, attachments.resourceId))
    .where(
      and(
        eq(attachments.workspaceId, scope.workspaceId),
        isNull(attachments.deletedAt),
        label ? eq(attachments.label, label) : undefined,
        term ? or(ilike(attachments.name, `%${term}%`), ilike(deals.title, `%${term}%`), ilike(projects.name, `%${term}%`), ilike(clients.name, `%${term}%`)) : undefined,
      ),
    )
    .orderBy(desc(attachments.createdAt));
  return rows.map(({ a, deal, dealProject, project, client, piece, resource }) => {
    if (a.contentPieceId) return { ...a, ownerKind: "content" as const, ownerTitle: piece ?? "Content", ownerHref: `/content/${a.contentPieceId}?tab=publish` };
    if (a.resourceId) return { ...a, ownerKind: "resource" as const, ownerTitle: resource ?? "Lead magnet", ownerHref: `/content?view=magnets` };
    if (a.dealId) return { ...a, ownerKind: "deal" as const, ownerTitle: deal ?? "Lead", ownerHref: dealProject ? `/projects/${dealProject}?tab=documents` : `/leads/${a.dealId}?tab=documents` };
    if (a.projectId) return { ...a, ownerKind: "project" as const, ownerTitle: project ?? "Project", ownerHref: `/projects/${a.projectId}?tab=documents` };
    return { ...a, ownerKind: "client" as const, ownerTitle: client ?? "Client", ownerHref: `/clients/${a.clientId}` };
  });
}

/** Count and total size per label, for the Documents page and Settings. */
export async function attachmentTotals(scope: TenantScope) {
  const d = await db(scope);
  const rows = await d
    .select({ label: attachments.label, n: count(), bytes: sum(attachments.bytes) })
    .from(attachments)
    .where(and(eq(attachments.workspaceId, scope.workspaceId), isNull(attachments.deletedAt)))
    .groupBy(attachments.label);
  const byLabel = Object.fromEntries(rows.map((r) => [r.label, Number(r.n)])) as Partial<Record<FileLabel, number>>;
  return {
    count: rows.reduce((s, r) => s + Number(r.n), 0),
    bytes: rows.reduce((s, r) => s + Number(r.bytes ?? 0), 0),
    byLabel,
  };
}

/** Files deleted before `before`: their Undo is long gone, so the objects can go too. */
// scoped: clean-up job across all workspaces (cron), by design
export async function expiredAttachments(before: Date) {
  const d = await db("system");
  return d
    .select({ id: attachments.id, workspaceId: attachments.workspaceId, location: attachments.location, key: attachments.key, thumbKey: attachments.thumbKey })
    .from(attachments)
    .where(and(isNotNull(attachments.deletedAt), lt(attachments.deletedAt, before)))
    .limit(500);
}

// scoped: clean-up job across all workspaces (cron), by design
export async function purgeAttachmentRows(ids: string[]) {
  if (!ids.length) return;
  const d = await db("system");
  await d.delete(attachments).where(inArray(attachments.id, ids));
}

/**
 * How long a deleted file waits before it leaves the bucket for good. The Undo
 * toast lasts seconds (longer while hovered); this outlasts it with room to spare.
 */
export const UNDO_GRACE_MS = 30_000;

/** Removes one deleted file for good, unless it was restored meanwhile. */
// scoped: clean-up job across all workspaces (cron), by design
export async function purgeDeletedFile(id: string) {
  const { deleteFiles } = await import("./storage");
  const d = await db("system");
  const [row] = await d
    .select({ id: attachments.id, workspaceId: attachments.workspaceId, location: attachments.location, key: attachments.key, thumbKey: attachments.thumbKey })
    .from(attachments)
    .where(and(eq(attachments.id, id), isNotNull(attachments.deletedAt)));
  if (!row) return;
  await deleteFiles([row]);
  await purgeAttachmentRows([row.id]);
}

/**
 * Removes every file deleted more than two minutes ago, from the bucket and then
 * the database: anything the per-delete clean-up missed (a server that stopped).
 */
export async function purgeDeletedFiles(now = new Date()) {
  const { deleteFiles } = await import("./storage");
  const expired = await expiredAttachments(new Date(now.getTime() - 4 * UNDO_GRACE_MS));
  await deleteFiles(expired);
  await purgeAttachmentRows(expired.map((e) => e.id));
  return expired.length;
}
