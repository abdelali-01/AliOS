import "server-only";
import type { TenantScope } from "./scope";
import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  DeleteObjectsCommand,
  GetBucketCorsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
  type CORSRule,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { db, schema } from "./db";
import { decrypt } from "./crypto";
import { opensInBrowser, type FileTarget } from "./files";
import type { FileLocation, StorageProvider, WorkspaceStorage } from "./db/schema";

/**
 * Uploaded files live in a private bucket. By default that's AliOS storage,
 * the operator's bucket (R2_* in the environment), shared by every workspace
 * and limited by its plan. A workspace's owners and admins can connect their
 * own S3-compatible bucket instead (workspace_storage): files then live there,
 * with no plan limit. Nothing in either is public: the browser uploads and
 * opens files only through links this server signs, each good for minutes.
 *
 * Every attachment row says which bucket holds it (`location`), so reads and
 * deletes always go to the right place, even halfway through a move.
 */

/** One bucket, as the rest of AliOS uses it. Tests swap in a fake. */
export type ObjectStore = {
  bucket: string;
  signPut(key: string, contentType: string): Promise<string>;
  signGet(key: string, opts?: { name?: string; download?: boolean }): Promise<string>;
  head(key: string): Promise<{ bytes: number; contentType: string | null } | null>;
  get(key: string): Promise<Uint8Array>;
  put(key: string, body: Uint8Array, contentType?: string | null): Promise<void>;
  remove(keys: string[]): Promise<void>;
};

/** How long a signed link works. */
const LINK_TTL_S = 10 * 60;

function s3Store(s3: S3Client, bucket: string): ObjectStore {
  return {
    bucket,
    signPut: (key, contentType) => getSignedUrl(s3, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }), { expiresIn: LINK_TTL_S }),
    signGet: (key, { name, download = false } = {}) => {
      const disposition = name ? `${download || !opensInBrowser(name) ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name)}` : download ? "attachment" : undefined;
      return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key, ResponseContentDisposition: disposition }), { expiresIn: LINK_TTL_S });
    },
    async head(key) {
      try {
        const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { bytes: Number(head.ContentLength ?? 0), contentType: head.ContentType ?? null };
      } catch {
        return null;
      }
    },
    async get(key) {
      const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!res.Body) throw new Error("The bucket returned no bytes.");
      return res.Body.transformToByteArray();
    },
    async put(key, body, contentType) {
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType ?? undefined }));
    },
    async remove(keys) {
      // S3 takes up to 1000 keys a call.
      for (let i = 0; i < keys.length; i += 1000) {
        await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true } }));
      }
    },
  };
}

// ---- AliOS storage: the operator's bucket ----

function managedEnv() {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET;
  return accountId && accessKeyId && secretAccessKey && bucket ? { accountId, accessKeyId, secretAccessKey, bucket } : null;
}

/** AliOS storage is available on this server. */
export function isManagedStorageAvailable() {
  return managedEnv() !== null;
}

const clients = globalThis as unknown as { aliosS3?: Map<string, S3Client> };

/** S3 clients are kept per configuration, so changed keys get a new one. */
function clientFor(cfg: { endpoint: string; region: string; accessKeyId: string; secretAccessKey: string; pathStyle: boolean }) {
  clients.aliosS3 ??= new Map();
  const id = createHash("sha256").update(JSON.stringify(cfg)).digest("hex");
  let c = clients.aliosS3.get(id);
  if (!c) {
    c = new S3Client({
      region: cfg.region,
      endpoint: cfg.endpoint,
      forcePathStyle: cfg.pathStyle,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
      // Newer SDKs add checksums some S3-compatible services refuse on presigned uploads.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
    clients.aliosS3.set(id, c);
  }
  return c;
}

function managedStore(): ObjectStore {
  const e = managedEnv();
  if (!e) throw new Error("AliOS storage isn't available on this server.");
  return s3Store(clientFor({ endpoint: `https://${e.accountId}.r2.cloudflarestorage.com`, region: "auto", accessKeyId: e.accessKeyId, secretAccessKey: e.secretAccessKey, pathStyle: false }), e.bucket);
}

// ---- The workspace's own bucket ----

/** What someone types to connect a bucket, before it's saved. */
export type OwnBucketInput = { provider: StorageProvider; bucket: string; region: string; accountId?: string; endpoint?: string; accessKeyId: string; secretAccessKey: string };

/** The S3 endpoint and region for a provider, from what the form asked for. Null when something it needs is missing or unsafe. */
export function endpointFor(i: Pick<OwnBucketInput, "provider" | "region" | "accountId" | "endpoint">): { endpoint: string; region: string } | null {
  const region = i.region.trim();
  switch (i.provider) {
    case "r2":
      return /^[a-f0-9]{32}$/i.test(i.accountId?.trim() ?? "") ? { endpoint: `https://${i.accountId!.trim().toLowerCase()}.r2.cloudflarestorage.com`, region: "auto" } : null;
    case "s3":
      return /^[a-z]{2}(-[a-z]+)+-\d$/.test(region) ? { endpoint: `https://s3.${region}.amazonaws.com`, region } : null;
    case "b2":
      return /^[a-z]{2}-[a-z]+-\d{3}$/.test(region) ? { endpoint: `https://s3.${region}.backblazeb2.com`, region } : null;
    case "wasabi":
      return /^[a-z]{2}(-[a-z]+)+-\d$/.test(region) ? { endpoint: `https://s3.${region}.wasabisys.com`, region } : null;
    case "custom": {
      let url: URL;
      try {
        url = new URL(i.endpoint?.trim() ?? "");
      } catch {
        return null;
      }
      // Keys go to this address: never plain http, never with a path or credentials in it.
      if (url.protocol !== "https:" || url.username || url.password || (url.pathname !== "/" && url.pathname !== "")) return null;
      return { endpoint: url.origin, region: region || "us-east-1" };
    }
  }
}

/** Virtual-hosted buckets only where the provider is known to support them. */
const pathStyle = (p: StorageProvider) => p !== "r2" && p !== "s3";

/** A store for keys as typed, to check them before they're saved. */
export function storeForInput(i: OwnBucketInput & { endpoint: string; region: string }): ObjectStore & { s3: S3Client } {
  const s3 = clientFor({ endpoint: i.endpoint, region: i.region, accessKeyId: i.accessKeyId, secretAccessKey: i.secretAccessKey, pathStyle: pathStyle(i.provider) });
  return { ...s3Store(s3, i.bucket), s3 };
}

function storeForRow(row: WorkspaceStorage): ObjectStore {
  return s3Store(
    clientFor({ endpoint: row.endpoint, region: row.region, accessKeyId: decrypt(row.accessKeyId), secretAccessKey: decrypt(row.secretAccessKey), pathStyle: pathStyle(row.provider) }),
    row.bucket,
  );
}

/** The workspace's own bucket, if it has one. */
// scoped: one workspace's own row, by its id; callers got the id from a scoped record or the session
export async function ownStorageOf(workspaceId: string): Promise<WorkspaceStorage | null> {
  const d = await db("system");
  const [row] = await d.select().from(schema.workspaceStorage).where(eq(schema.workspaceStorage.workspaceId, workspaceId));
  return row ?? null;
}

// ---- Picking the bucket ----

let testStores: ((workspaceId: string, location: FileLocation) => ObjectStore) | null = null;
/** Tests: every bucket becomes the fake this returns. */
export function setStoresForTests(f: typeof testStores) {
  testStores = f;
}

/** AliOS storage, or the tests' fake: for the service's own files (payment receipts). Null when neither is there. */
export function serviceStore(): ObjectStore | null {
  if (testStores) return testStores("service", "managed");
  return isManagedStorageAvailable() ? managedStore() : null;
}

/** The bucket that holds files at `location` for this workspace. Throws when it isn't available. */
export async function storeAt(workspaceId: string, location: FileLocation): Promise<ObjectStore> {
  if (testStores) return testStores(workspaceId, location);
  if (location === "managed") return managedStore();
  const row = await ownStorageOf(workspaceId);
  if (!row) throw new Error("This workspace's own bucket isn't connected any more.");
  return storeForRow(row);
}

/** Where a new upload goes: the own bucket while it's connected (or being moved into), else AliOS storage. Null when neither is available. */
export async function uploadLocation(workspaceId: string): Promise<FileLocation | null> {
  const own = await ownStorageOf(workspaceId);
  if (own && own.status !== "moving_out") return "own";
  return testStores || isManagedStorageAvailable() ? "managed" : null;
}

/** Files can be uploaded in this workspace: it has its own bucket, or AliOS storage is available. */
export async function canUpload(workspaceId: string) {
  return (await uploadLocation(workspaceId)) !== null;
}

// ---- Files ----

const FOLDER: Record<FileTarget["kind"], string> = { deal: "leads", project: "projects", client: "clients", content: "content", resource: "resources" };

/** Each record's files have their own folder inside its workspace's, so a signed upload can only land on the record it was signed for. */
export function folderFor(scope: TenantScope, target: FileTarget) {
  return `alios/w/${scope.workspaceId}/${FOLDER[target.kind]}/${target.id}`;
}

/** A new, unguessable key that still reads as the file's name in the bucket. The same key in either bucket. */
export function newKey(scope: TenantScope, target: FileTarget, name: string) {
  const safe = name.normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").slice(-80) || "file";
  return `${folderFor(scope, target)}/${randomUUID()}-${safe}`;
}

/** A stored file, as much as storage needs to know about it. */
export type StoredFile = { workspaceId: string; location: FileLocation; key: string; thumbKey?: string | null };

/** A link that opens the file (or saves it, with `download`) and stops working after ten minutes. */
export async function downloadUrl(file: StoredFile, opts: { name?: string; download?: boolean; thumb?: boolean } = {}) {
  const store = await storeAt(file.workspaceId, file.location);
  return opts.thumb && file.thumbKey ? store.signGet(file.thumbKey) : store.signGet(file.key, opts);
}

/** The file's bytes, for reading its text. */
export async function fetchObject(file: StoredFile): Promise<Uint8Array> {
  return (await storeAt(file.workspaceId, file.location)).get(file.key);
}

/** What really landed in the bucket: the browser's word isn't trusted for the size. */
export async function statObject(file: StoredFile) {
  return (await storeAt(file.workspaceId, file.location)).head(file.key);
}

/**
 * Removes files' objects (and thumbnails) for good, each from its own bucket.
 * Missing ones are ignored; a bucket that can't be reached is skipped.
 */
export async function deleteFiles(files: StoredFile[]) {
  const groups = new Map<string, { workspaceId: string; location: FileLocation; keys: string[] }>();
  for (const f of files) {
    const id = `${f.workspaceId}:${f.location}`;
    const g = groups.get(id) ?? { workspaceId: f.workspaceId, location: f.location, keys: [] };
    g.keys.push(f.key, ...(f.thumbKey ? [f.thumbKey] : []));
    groups.set(id, g);
  }
  for (const g of groups.values()) {
    if (!g.keys.length) continue;
    try {
      await (await storeAt(g.workspaceId, g.location)).remove(g.keys);
    } catch (err) {
      console.error("[storage] delete", g.location, err);
    }
  }
}

// ---- CORS: the browser uploads straight to the bucket ----

/** The CORS rule a bucket needs for AliOS: PUT and GET from the app's address. */
export function corsRule(origin: string): CORSRule {
  return { AllowedOrigins: [origin], AllowedMethods: ["PUT", "GET"], AllowedHeaders: ["*"], ExposeHeaders: ["ETag"], MaxAgeSeconds: 3600 };
}

/** The same rule as JSON to paste, in the shape R2's and S3's consoles take. */
export function corsJson(origin: string) {
  return JSON.stringify([{ AllowedOrigins: [origin], AllowedMethods: ["PUT", "GET"], AllowedHeaders: ["*"], ExposeHeaders: ["ETag"], MaxAgeSeconds: 3600 }], null, 2);
}

/**
 * Adds AliOS's rule to the bucket's CORS, keeping the rules already there.
 * True when the bucket allows this origin afterwards; false when the keys may
 * not change CORS (common for object-only tokens): then people paste it.
 */
export async function ensureCors(s3: S3Client, bucket: string, origin: string): Promise<boolean> {
  let rules: CORSRule[] = [];
  try {
    rules = (await s3.send(new GetBucketCorsCommand({ Bucket: bucket }))).CORSRules ?? [];
  } catch {
    // No CORS yet, or not allowed to read it: try to write ours anyway.
  }
  const covered = rules.some((r) => (r.AllowedOrigins ?? []).some((o) => o === origin || o === "*") && ["PUT", "GET"].every((m) => (r.AllowedMethods ?? []).includes(m)));
  if (covered) return true;
  try {
    await s3.send(new PutBucketCorsCommand({ Bucket: bucket, CORSConfiguration: { CORSRules: [...rules, corsRule(origin)] } }));
    return true;
  } catch {
    return false;
  }
}
