import "server-only";
import { and, count, eq, ne } from "drizzle-orm";
import { db, schema } from "./db";
import { ownStorageOf, storeAt } from "./storage";
import type { FileLocation } from "./db/schema";

// Moving a workspace's files between AliOS storage and its own bucket.
//
// Connecting a bucket sets workspace_storage.status to moving_in; disconnecting
// sets moving_out. Then batches copy one file at a time: read it from the
// source, write it to the destination, check the size that landed, record the
// new location, and only then delete the source. Into their bucket, our copy is
// deleted; back out of it, theirs is kept (it's their bucket). Each file's
// `location` is the truth, so a batch can stop anywhere (a timeout, a deploy)
// and the next one carries on. There's no cron: the Storage page asks for the
// next batch while it's open, and connecting and every upload nudge it too.
//
// When no file is left at the source, moving_in becomes active, and moving_out
// removes the row: the workspace is back on AliOS storage.

const { attachments, workspaceStorage } = schema;

/** One batch: enough to finish well inside a serverless request. */
const BUDGET_MS = 20_000;
const BATCH = 10;

export type MoveProgress = { direction: "in" | "out"; total: number; moved: number; done: boolean; error: string | null };

/** Moves already running in this process, so two requests don't copy the same files at once. */
const running = new Set<string>();

/** How far a move has got: files (deleted ones included, until purged) now at the destination, of all. */
// scoped: one workspace's files, by its id
export async function moveProgress(workspaceId: string, target: FileLocation) {
  const d = await db("system");
  const [all, there] = await Promise.all([
    d.select({ n: count() }).from(attachments).where(eq(attachments.workspaceId, workspaceId)),
    d.select({ n: count() }).from(attachments).where(and(eq(attachments.workspaceId, workspaceId), eq(attachments.location, target))),
  ]);
  return { total: Number(all[0]?.n ?? 0), moved: Number(there[0]?.n ?? 0) };
}

/**
 * Moves the next files of a move in progress, for up to `budgetMs`. Null when
 * the workspace isn't moving anything. Safe to call often and from anywhere.
 */
// scoped: one workspace's own files and its own bucket row, by its id
export async function continueStorageMove(workspaceId: string, { budgetMs = BUDGET_MS }: { budgetMs?: number } = {}): Promise<MoveProgress | null> {
  const own = await ownStorageOf(workspaceId);
  if (!own || own.status === "active") return null;
  const direction = own.status === "moving_in" ? "in" : "out";
  const source: FileLocation = direction === "in" ? "managed" : "own";
  const target: FileLocation = direction === "in" ? "own" : "managed";

  let error: string | null = null;
  if (!running.has(workspaceId)) {
    running.add(workspaceId);
    try {
      error = await moveFiles(workspaceId, source, target, Date.now() + budgetMs);
    } finally {
      running.delete(workspaceId);
    }
  }

  const d = await db("system");
  const { total, moved } = await moveProgress(workspaceId, target);
  const done = moved === total;
  if (done) {
    if (direction === "in") {
      // scoped: this workspace's own row
      await d.update(workspaceStorage).set({ status: "active", lastError: null }).where(and(eq(workspaceStorage.workspaceId, workspaceId), eq(workspaceStorage.status, "moving_in")));
    } else {
      // scoped: this workspace's own row: back on AliOS storage, its bucket forgotten (the files in it stay there)
      await d.delete(workspaceStorage).where(and(eq(workspaceStorage.workspaceId, workspaceId), eq(workspaceStorage.status, "moving_out")));
    }
  } else {
    // scoped: this workspace's own row
    await d.update(workspaceStorage).set({ lastError: error }).where(eq(workspaceStorage.workspaceId, workspaceId));
  }
  return { direction, total, moved, done, error: done ? null : error };
}

/** Copies files until none are left at the source or time is up. Returns why it stopped early, if it failed. */
// scoped: one workspace's files, by its id
async function moveFiles(workspaceId: string, source: FileLocation, target: FileLocation, deadline: number): Promise<string | null> {
  const d = await db("system");
  let from, to;
  try {
    [from, to] = await Promise.all([storeAt(workspaceId, source), storeAt(workspaceId, target)]);
  } catch (err) {
    return reason(err);
  }
  while (Date.now() < deadline) {
    const batch = await d
      .select({ id: attachments.id, key: attachments.key, thumbKey: attachments.thumbKey, mime: attachments.mime })
      .from(attachments)
      .where(and(eq(attachments.workspaceId, workspaceId), eq(attachments.location, source)))
      .limit(BATCH);
    if (!batch.length) return null;
    for (const file of batch) {
      if (Date.now() >= deadline) return null;
      try {
        let thumbKey = file.thumbKey;
        await copy(from, to, file.key, file.mime);
        // A thumbnail is a nicety: one that's gone is dropped, and the original stands in.
        if (thumbKey && !(await copy(from, to, thumbKey, "image/webp").catch(() => false))) thumbKey = null;
        await d
          .update(attachments)
          .set({ location: target, thumbKey })
          .where(and(eq(attachments.id, file.id), eq(attachments.workspaceId, workspaceId), eq(attachments.location, source)));
        // Only now, with the copy checked and recorded: our copy goes. Theirs stays when moving back out.
        if (source === "managed") await from.remove([file.key, ...(file.thumbKey ? [file.thumbKey] : [])]).catch(() => {});
      } catch (err) {
        console.error("[storage move]", workspaceId, file.id, err);
        return reason(err);
      }
    }
  }
  return null;
}

type Store = Awaited<ReturnType<typeof storeAt>>;

/**
 * Copies one object and checks the size that landed. False when it isn't at
 * the source but is already at the destination (an earlier batch got that far)
 * or is missing from both: there's nothing left to copy.
 */
async function copy(from: Store, to: Store, key: string, contentType: string | null): Promise<boolean> {
  const head = await from.head(key);
  if (!head) return Boolean(await to.head(key));
  const bytes = await from.get(key);
  await to.put(key, bytes, head.contentType ?? contentType);
  const landed = await to.head(key);
  if (!landed || landed.bytes !== head.bytes) throw new Error(`The copy of a file in ${to.bucket} came out the wrong size.`);
  return true;
}

/** A failure in words to show on the Storage page. */
function reason(err: unknown) {
  const e = err as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } };
  const status = e.$metadata?.httpStatusCode;
  if (e.name === "AccessDenied" || status === 403) return "The bucket refused access. Check that the keys can still read and write it.";
  if (e.name === "NoSuchBucket" || status === 404) return "The bucket wasn't found. It may have been deleted or renamed.";
  if (e.name === "InvalidAccessKeyId" || e.name === "SignatureDoesNotMatch") return "The bucket's keys don't work any more. Update them.";
  return e.message ? `Moving files stopped: ${e.message}` : "Moving files stopped. It will try again.";
}

/** Carries on every move in progress, for the scheduler: a move nobody is watching still finishes. */
// scoped: clean-up job across all workspaces (cron), by design; each move then works on its own workspace only
export async function continuePendingMoves(budgetMs = 20_000) {
  const d = await db("system");
  const pending = await d.select({ workspaceId: workspaceStorage.workspaceId }).from(workspaceStorage).where(ne(workspaceStorage.status, "active"));
  const deadline = Date.now() + budgetMs;
  for (const { workspaceId } of pending) {
    const left = deadline - Date.now();
    if (left <= 1_000) break;
    await continueStorageMove(workspaceId, { budgetMs: left }).catch(() => {});
  }
  return pending.length;
}
