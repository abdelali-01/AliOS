"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { after } from "next/server";
import { and, eq, isNull, sum } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { encrypt } from "@/lib/crypto";
import { appUrl } from "@/lib/google";
import { managerOrError } from "@/lib/manager";
import { SUDO_REQUIRED } from "@/lib/sudo";
import { limitsOf, usage } from "@/lib/limits";
import { formatBytes } from "@/lib/files";
import { logAuthEvent } from "@/lib/auth-events";
import { requireWorkspace } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { corsJson, endpointFor, ensureCors, ownStorageOf, storeForInput, type OwnBucketInput } from "@/lib/storage";
import { continueStorageMove, type MoveProgress } from "@/lib/storage-move";
import { STORAGE_PROVIDERS } from "@/lib/db/schema";

// The workspace's own bucket (Settings → Storage): owners and admins connect it,
// after a recent "confirm it's you", since its keys open every file in the
// workspace. Connecting is two calls around a check the browser makes itself:
//   1. checkBucket: the keys work (write, read, delete), and CORS is set or
//      can't be (then the person pastes it). Returns a signed PUT link.
//   2. the browser PUTs a few bytes to that link: proof CORS lets it upload.
//   3. connectBucket: that upload landed; the keys are saved encrypted and
//      files start moving in.

const { workspaceStorage, attachments } = schema;

const input = z.object({
  provider: z.enum(STORAGE_PROVIDERS),
  bucket: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, t("storageSettings.errors.bucketName")),
  region: z.string().trim().max(40).default(""),
  accountId: z.string().trim().max(64).optional(),
  endpoint: z.string().trim().max(200).optional(),
  accessKeyId: z.string().trim().min(8, t("storageSettings.errors.accessKey")).max(200),
  secretAccessKey: z.string().trim().min(8, t("storageSettings.errors.secret")).max(300),
});

export type CheckStep = "keys" | "cors" | "browser";
export type CheckResult =
  | { ok: true; checkKey: string; uploadUrl: string; corsSet: boolean; cors: string }
  | { ok: false; step: CheckStep; error: string; cors?: string };

/** Owners and admins (managerOrError), recently confirmed: the keys open every file in the workspace. */
const confirmed = (ctx: { session: { sudoUntil: Date | null } }) => Boolean(ctx.session.sudoUntil && ctx.session.sudoUntil.getTime() > Date.now());

function parse(raw: unknown): { ok: true; value: OwnBucketInput & { endpoint: string; region: string } } | { ok: false; error: string } {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? t("storageSettings.errors.form") };
  const at = endpointFor(parsed.data);
  if (!at) return { ok: false, error: t(`storageSettings.errors.where.${parsed.data.provider}`) };
  return { ok: true, value: { ...parsed.data, ...at } };
}

/** A storage error in words, for the step that failed. */
function keysProblem(err: unknown) {
  const e = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number }; code?: string };
  const name = e.name ?? e.Code ?? "";
  const status = e.$metadata?.httpStatusCode;
  if (name === "InvalidAccessKeyId" || name === "SignatureDoesNotMatch" || name === "InvalidToken" || status === 401) return t("storageSettings.errors.keys");
  if (name === "NoSuchBucket" || status === 404) return t("storageSettings.errors.noBucket");
  if (name === "AccessDenied" || status === 403) return t("storageSettings.errors.denied");
  if (e.code === "ENOTFOUND" || e.code === "ECONNREFUSED" || name === "TimeoutError") return t("storageSettings.errors.unreachable");
  return t("storageSettings.errors.other");
}

/** Step 1: the keys can write, read and delete in this bucket; CORS is set, or the JSON to paste. */
export async function checkBucket(raw: unknown): Promise<CheckResult> {
  const ctx = await managerOrError();
  if ("error" in ctx) return { ok: false, step: "keys", error: ctx.error };
  if (!confirmed(ctx)) return { ok: false, step: "keys", error: SUDO_REQUIRED };
  const p = parse(raw);
  if (!p.ok) return { ok: false, step: "keys", error: p.error };
  const store = storeForInput(p.value);
  const probe = `alios/.check/${randomUUID()}`;
  try {
    await store.put(probe, new TextEncoder().encode("AliOS checks it can use this bucket. Safe to delete."), "text/plain");
    const head = await store.head(probe);
    if (!head) throw Object.assign(new Error("not readable"), { name: "AccessDenied" });
    await store.get(probe);
    await store.remove([probe]);
  } catch (err) {
    console.error("[storage check]", err);
    return { ok: false, step: "keys", error: keysProblem(err) };
  }

  const origin = new URL(appUrl()).origin;
  const corsSet = await ensureCors(store.s3, store.bucket, origin);
  const checkKey = `alios/.check/${randomUUID()}-browser`;
  return { ok: true, checkKey, uploadUrl: await store.signPut(checkKey, "text/plain"), corsSet, cors: corsJson(origin) };
}

/**
 * Step 3: the browser's upload landed, so the bucket works end to end. Saves
 * the keys (encrypted) and starts moving files in. On a connected workspace,
 * the same bucket's keys are replaced and nothing moves.
 */
export async function connectBucket(raw: unknown, checkKey: string): Promise<{ ok: true } | { ok: false; step: CheckStep; error: string }> {
  const ctx = await managerOrError();
  if ("error" in ctx) return { ok: false, step: "keys", error: ctx.error };
  if (!confirmed(ctx)) return { ok: false, step: "keys", error: SUDO_REQUIRED };
  const p = parse(raw);
  if (!p.ok) return { ok: false, step: "keys", error: p.error };
  if (!/^alios\/\.check\/[0-9a-f-]{36}-browser$/.test(checkKey)) return { ok: false, step: "browser", error: t("storageSettings.errors.browser") };
  const v = p.value;
  const store = storeForInput(v);
  if (!(await store.head(checkKey))) return { ok: false, step: "browser", error: t("storageSettings.errors.browser") };
  await store.remove([checkKey]).catch(() => {});

  const { scope, user } = ctx;
  const existing = await ownStorageOf(scope.workspaceId);
  // Switching to another bucket means moving everything twice: disconnect, then connect the new one.
  if (existing && (existing.bucket !== v.bucket || existing.endpoint !== v.endpoint)) return { ok: false, step: "keys", error: t("storageSettings.errors.otherBucket") };
  if (existing?.status === "moving_out") return { ok: false, step: "keys", error: t("storageSettings.errors.movingOut") };

  const row = {
    provider: v.provider,
    endpoint: v.endpoint,
    region: v.region,
    bucket: v.bucket,
    accountId: v.provider === "r2" ? (v.accountId?.toLowerCase() ?? null) : null,
    accessKeyId: encrypt(v.accessKeyId),
    secretAccessKey: encrypt(v.secretAccessKey),
    keyHint: v.accessKeyId.slice(-4),
    lastError: null,
    checkedAt: new Date(),
  };
  const d = await db(scope);
  if (existing) {
    await d.update(workspaceStorage).set(row).where(eq(workspaceStorage.workspaceId, scope.workspaceId));
    await logAuthEvent(user.id, "storage_keys_updated", { workspace: scope.workspaceId, bucket: v.bucket });
  } else {
    await d.insert(workspaceStorage).values({ ...row, workspaceId: scope.workspaceId, status: "moving_in", connectedBy: user.id });
    await logAuthEvent(user.id, "storage_connected", { workspace: scope.workspaceId, bucket: v.bucket });
  }
  after(() => continueStorageMove(scope.workspaceId).catch(() => {}));
  refresh();
  return { ok: true };
}

/**
 * Back to AliOS storage: files are copied back (their bucket keeps its copies).
 * Only when they fit the plan's storage, since that's where they'll count again.
 */
export async function disconnectBucket(): Promise<{ ok: true } | { error: string }> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  if (!confirmed(ctx)) return { error: SUDO_REQUIRED };
  const { scope, user } = ctx;
  const existing = await ownStorageOf(scope.workspaceId);
  if (!existing || existing.status === "moving_out") return { ok: true };

  const d = await db(scope);
  const [[own], { limits }, used] = await Promise.all([
    d
      .select({ bytes: sum(attachments.bytes) })
      .from(attachments)
      .where(and(eq(attachments.workspaceId, scope.workspaceId), eq(attachments.location, "own"), isNull(attachments.deletedAt))),
    limitsOf(scope),
    usage(scope),
  ]);
  const ownBytes = Number(own?.bytes ?? 0);
  if (used.storage + ownBytes > limits.storage) {
    return { error: t("storageSettings.errors.tooBig", { used: formatBytes(used.storage + ownBytes), allowed: formatBytes(limits.storage) }) };
  }
  await d.update(workspaceStorage).set({ status: "moving_out", lastError: null }).where(eq(workspaceStorage.workspaceId, scope.workspaceId));
  await logAuthEvent(user.id, "storage_disconnected", { workspace: scope.workspaceId, bucket: existing.bucket });
  after(() => continueStorageMove(scope.workspaceId).catch(() => {}));
  refresh();
  return { ok: true };
}

/** For the Disconnect dialog: the toast to show, either way. */
export async function disconnectBucketWithToast(): Promise<string> {
  const done = await disconnectBucket();
  return "error" in done ? done.error : t("storageSettings.own.disconnecting");
}

/** The next batch of a move, for the Storage page while it's open. Any member may nudge it; it only carries on what an owner started. */
export async function continueMove(): Promise<MoveProgress | null> {
  const { scope } = await requireWorkspace();
  const progress = await continueStorageMove(scope.workspaceId, { budgetMs: 8_000 });
  if (progress?.done) refresh();
  return progress;
}
