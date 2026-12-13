"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { assertStorageFor } from "@/lib/limits";
import { asFormState } from "@/lib/ops/errors";
import { getDeal } from "@/lib/data";
import { getProject } from "@/lib/data-projects";
import { getClient } from "@/lib/data-clients";
import { getPieceRow } from "@/lib/ops/documents";
import { getResource } from "@/lib/ops/resources";
import { UNDO_GRACE_MS, getAttachment, purgeDeletedFile, purgeDeletedFiles } from "@/lib/data-attachments";
import { logActivity } from "@/lib/activity";
import { logProjectActivity } from "@/lib/project-process";
import { deleteFiles, folderFor, newKey, storeAt, uploadLocation } from "@/lib/storage";
import { continueStorageMove } from "@/lib/storage-move";
import { FILE_LABELS, contentTypeFor, extensionOf, fileProblem, isDrawable, isImageName, type FileTarget } from "@/lib/files";
import type { Attachment } from "@/lib/db/schema";

const { attachments } = schema;

const target = z.object({ kind: z.enum(["deal", "project", "client", "content", "resource"]), id: z.uuid() });

/** The record the files go on, if it's yours. */
async function ownedTarget(raw: unknown) {
  const { user, scope } = await requireWorkspace();
  const parsed = target.safeParse(raw);
  if (!parsed.success) return null;
  const t = parsed.data;
  const found =
    t.kind === "deal"
      ? await getDeal(scope, t.id)
      : t.kind === "project"
        ? await getProject(scope, t.id)
        : t.kind === "content"
          ? await getPieceRow(scope, t.id)
          : t.kind === "resource"
            ? await getResource(scope, t.id)
            : await getClient(scope, t.id);
  return found ? { user, scope, target: t as FileTarget } : null;
}

async function ownedAttachment(id: string) {
  const { scope } = await requireWorkspace();
  const a = await getAttachment(scope, id);
  if (!a) throw new Error("File not found");
  return a;
}

const incoming = z.object({
  name: z.string().trim().min(1).max(200),
  bytes: z.number().int().nonnegative(),
  type: z.string().max(120),
  /** The browser will also upload a small WebP of the image. */
  thumb: z.boolean(),
});

export type UploadSlot = { key: string; url: string; contentType: string; thumbKey: string | null; thumbUrl: string | null };

/**
 * Signs one upload straight from the browser to the workspace's bucket (its own,
 * or AliOS storage): a PUT link for the file, and one for its thumbnail. The
 * bytes never pass through AliOS.
 */
export async function prepareUpload(raw: FileTarget, file: z.input<typeof incoming>): Promise<UploadSlot | { error: string; upgrade?: boolean }> {
  const owned = await ownedTarget(raw);
  if (!owned) return { error: "That record no longer exists." };
  const location = await uploadLocation(owned.scope.workspaceId);
  if (!location) return { error: "File uploads aren't available right now." };
  const parsed = incoming.safeParse(file);
  if (!parsed.success) return { error: "That file can't be uploaded." };
  const f = parsed.data;
  const problem = fileProblem(f.name, f.bytes);
  if (problem) return { error: problem };
  // The plan's storage (P5.9), before anything reaches the bucket. A bucket of the workspace's own has no plan limit.
  if (location === "managed") {
    const room = await asFormState(() => assertStorageFor(owned.scope, f.bytes));
    if ("error" in room) return { error: room.error, upgrade: true };
  }

  const contentType = contentTypeFor(f.name);
  const key = newKey(owned.scope, owned.target, f.name);
  const thumbKey = f.thumb && isDrawable(f.name) ? `${key}.thumb.webp` : null;
  try {
    const store = await storeAt(owned.scope.workspaceId, location);
    const [url, thumbUrl] = await Promise.all([store.signPut(key, contentType), thumbKey ? store.signPut(thumbKey, "image/webp") : null]);
    return { key, url, contentType, thumbKey, thumbUrl };
  } catch {
    return { error: "File uploads aren't available right now." };
  }
}

const saved = z.object({
  key: z.string().min(1).max(400),
  thumbKey: z.string().max(420).nullable(),
  name: z.string().trim().min(1).max(200),
  label: z.enum(FILE_LABELS).optional(),
  width: z.number().int().positive().max(100_000).optional(),
  height: z.number().int().positive().max(100_000).optional(),
});

/** Records a file the browser just uploaded, after the bucket confirms it's there. */
export async function saveAttachment(raw: FileTarget, input: z.input<typeof saved>): Promise<{ id: string } | { error: string; upgrade?: boolean }> {
  const owned = await ownedTarget(raw);
  if (!owned) return { error: "That record no longer exists." };
  const parsed = saved.safeParse(input);
  if (!parsed.success) return { error: "The upload didn't come through. Try again." };
  const { scope, target: t } = owned;
  const f = parsed.data;

  // Keys are signed for one record's folder; anything else isn't this record's file.
  const folder = `${folderFor(scope, t)}/`;
  if (!f.key.startsWith(folder) || (f.thumbKey && f.thumbKey !== `${f.key}.thumb.webp`)) return { error: "The upload didn't come through. Try again." };
  // The bucket it was signed for. Had the workspace switched meanwhile, the file isn't where this looks, and isn't saved.
  const location = await uploadLocation(scope.workspaceId);
  if (!location) return { error: "File uploads aren't available right now." };
  const stored = { workspaceId: scope.workspaceId, location, key: f.key, thumbKey: f.thumbKey };
  const store = await storeAt(scope.workspaceId, location);
  const [object, thumb] = await Promise.all([store.head(f.key), f.thumbKey ? store.head(f.thumbKey) : null]);
  if (!object) return { error: "The file didn't reach storage. Try again." };
  const problem = fileProblem(f.name, object.bytes);
  if (problem) {
    await deleteFiles([stored]);
    return { error: problem };
  }
  // Checked again with the size that actually arrived, in case two uploads raced for the last space.
  if (location === "managed") {
    const room = await asFormState(() => assertStorageFor(scope, object.bytes));
    if ("error" in room) {
      await deleteFiles([stored]);
      return { error: room.error, upgrade: true };
    }
  }

  const d = await db(scope);
  const [row] = await d
    .insert(attachments)
    .values({
      workspaceId: scope.workspaceId, ownerId: scope.userId,
      dealId: t.kind === "deal" ? t.id : null,
      projectId: t.kind === "project" ? t.id : null,
      clientId: t.kind === "client" ? t.id : null,
      contentPieceId: t.kind === "content" ? t.id : null,
      resourceId: t.kind === "resource" ? t.id : null,
      key: f.key,
      // A thumbnail that didn't make it isn't kept: the original stands in for it.
      thumbKey: thumb ? f.thumbKey : null,
      location,
      bytes: object.bytes,
      width: f.width ?? null,
      height: f.height ?? null,
      name: f.name,
      mime: object.contentType,
      label: f.label ?? (isImageName(f.name) ? "asset" : "other"),
    })
    .onConflictDoNothing()
    .returning({ id: attachments.id });
  if (!row) return { error: "That file is already here." };

  // A good moment to clear out files deleted a while ago, and to carry on a move between buckets.
  after(async () => {
    await purgeDeletedFiles().catch(() => {});
    await continueStorageMove(scope.workspaceId).catch(() => {});
  });
  if (t.kind === "deal") await logActivity(t.id, "file", `File added: ${f.name}`, scope.userId);
  if (t.kind === "project") await logProjectActivity(t.id, "file", `File added: ${f.name}`, scope.userId);
  refresh();
  return { id: row.id };
}

const fileName = z.string().trim().min(1, "Give the file a name.").max(200);

/** Renames the file in AliOS; its key in the bucket stays. The extension stays too. */
export async function renameAttachment(id: string, name: string): Promise<{ ok: true } | { error: string }> {
  const { scope } = await requireWorkspace();
  const a = await ownedAttachment(id);
  const parsed = fileName.safeParse(name);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Give the file a name." };
  const ext = extensionOf(a.name);
  const next = ext && extensionOf(parsed.data) !== ext ? `${parsed.data}.${ext}` : parsed.data;
  const d = await db(scope);
  await d.update(attachments).set({ name: next }).where(and(eq(attachments.id, a.id), eq(attachments.workspaceId, a.workspaceId)));
  refresh();
  return { ok: true };
}

export async function setAttachmentLabel(id: string, label: string): Promise<{ ok: true } | { error: string }> {
  const { scope } = await requireWorkspace();
  const a = await ownedAttachment(id);
  const parsed = z.enum(FILE_LABELS).safeParse(label);
  if (!parsed.success) return { error: "Pick a label." };
  const d = await db(scope);
  await d.update(attachments).set({ label: parsed.data }).where(and(eq(attachments.id, a.id), eq(attachments.workspaceId, a.workspaceId)));
  refresh();
  return { ok: true };
}

/** Hides the file at once, then removes it from the bucket once its Undo has passed. */
export async function deleteAttachment(id: string): Promise<Attachment | null> {
  const { scope } = await requireWorkspace();
  const a = await ownedAttachment(id);
  const d = await db(scope);
  const [removed] = await d
    .update(attachments)
    .set({ deletedAt: new Date() })
    .where(and(eq(attachments.id, a.id), eq(attachments.workspaceId, a.workspaceId)))
    .returning();
  // Once Undo is out of reach, the file leaves the bucket for good; older leftovers go with it.
  after(async () => {
    await new Promise((r) => setTimeout(r, UNDO_GRACE_MS));
    await purgeDeletedFile(a.id).catch(() => {});
    await purgeDeletedFiles().catch(() => {});
  });
  refresh();
  return removed ?? null;
}

export async function restoreAttachment(snapshot: Attachment) {
  const { scope } = await requireWorkspace();
  // Too late once the file has left the bucket; there's nothing to bring back.
  const a = await getAttachment(scope, snapshot.id);
  if (!a) return;
  const d = await db(scope);
  await d.update(attachments).set({ deletedAt: null }).where(and(eq(attachments.id, a.id), eq(attachments.workspaceId, scope.workspaceId)));
  refresh();
}
