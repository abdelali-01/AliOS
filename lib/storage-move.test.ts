// A workspace's own bucket: files move into it when it's connected and back out
// when it's disconnected (lib/storage-move.ts), one checked file at a time, so a
// move can stop anywhere and carry on. Files there don't count toward the plan.
// The buckets here are fakes in memory (setStoresForTests).
import { before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { TenantScope } from "./scope";
import type { ObjectStore } from "./storage";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

type Obj = { bytes: Uint8Array; contentType: string | null };
const buckets = { managed: new Map<string, Obj>(), own: new Map<string, Obj>() };
/** Puts into the own bucket fail after this many, to stop a move halfway. */
let putsBeforeFailure = Infinity;

function fake(location: "managed" | "own"): ObjectStore {
  const m = buckets[location];
  return {
    bucket: location,
    signPut: async (key) => `https://${location}.test/${key}?put`,
    signGet: async (key) => `https://${location}.test/${key}`,
    head: async (key) => (m.has(key) ? { bytes: m.get(key)!.bytes.length, contentType: m.get(key)!.contentType } : null),
    get: async (key) => {
      const o = m.get(key);
      if (!o) throw new Error("NoSuchKey");
      return o.bytes;
    },
    put: async (key, bytes, contentType) => {
      if (location === "own" && putsBeforeFailure-- <= 0) throw Object.assign(new Error("Access Denied"), { name: "AccessDenied" });
      m.set(key, { bytes, contentType: contentType ?? null });
    },
    remove: async (keys) => keys.forEach((k) => m.delete(k)),
  };
}

let scope: TenantScope;
let dealId = "";
const keys: string[] = [];

before(async () => {
  console.log = () => {};
  console.error = () => {}; // the move logs the failures this suite causes on purpose
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const { createLead } = await import("./ops/deals");
  const { setStoresForTests } = await import("./storage");
  setStoresForTests((_ws, location) => fake(location));
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email: "owner@move.test", name: "Owner", passwordHash: "x" }).returning();
  scope = { workspaceId: await createPersonalWorkspace(sys, u.id), userId: u.id, role: "owner" };
  dealId = (await createLead(scope, { title: "Client site" })).id;
});

/** Three files in AliOS storage, the first with a thumbnail; the second's thumbnail is already gone. */
async function seedFiles() {
  const { db, schema } = await import("./db");
  const sys = await db("system");
  await sys.delete(schema.attachments).where(eq(schema.attachments.workspaceId, scope.workspaceId));
  buckets.managed.clear();
  buckets.own.clear();
  keys.length = 0;
  for (const [i, name] of ["spec.pdf", "logo.png", "brief.docx"].entries()) {
    const key = `alios/w/${scope.workspaceId}/leads/${dealId}/${i}-${name}`;
    keys.push(key);
    const bytes = new TextEncoder().encode(`file ${i} `.repeat(100 * (i + 1)));
    buckets.managed.set(key, { bytes, contentType: "application/octet-stream" });
    const thumbKey = i < 2 ? `${key}.thumb.webp` : null;
    if (i === 0) buckets.managed.set(thumbKey!, { bytes: new Uint8Array([1, 2, 3]), contentType: "image/webp" });
    await sys.insert(schema.attachments).values({ workspaceId: scope.workspaceId, ownerId: scope.userId, dealId, key, thumbKey, name, bytes: bytes.length, label: "other" });
  }
}

async function connect(status: "moving_in" | "moving_out" = "moving_in") {
  const { db, schema } = await import("./db");
  const { encrypt } = await import("./crypto");
  const sys = await db("system");
  await sys.delete(schema.workspaceStorage).where(eq(schema.workspaceStorage.workspaceId, scope.workspaceId));
  await sys.insert(schema.workspaceStorage).values({
    workspaceId: scope.workspaceId, provider: "r2", endpoint: "https://abc.r2.cloudflarestorage.com", region: "auto", bucket: "own",
    accessKeyId: encrypt("key-id-1234"), secretAccessKey: encrypt("secret"), keyHint: "1234", status, connectedBy: scope.userId,
  });
}

async function rows() {
  const { db, schema } = await import("./db");
  return (await db(scope)).select().from(schema.attachments).where(eq(schema.attachments.workspaceId, scope.workspaceId));
}

beforeEach(() => {
  putsBeforeFailure = Infinity;
});

describe("moving files into the workspace's own bucket", () => {
  test("uploads go to the own bucket as soon as it's connected", async () => {
    await seedFiles();
    const { uploadLocation } = await import("./storage");
    assert.equal(await uploadLocation(scope.workspaceId), "managed");
    await connect();
    assert.equal(await uploadLocation(scope.workspaceId), "own");
  });

  test("a move that stops halfway keeps every file readable, and carries on", async () => {
    await seedFiles();
    await connect();
    const { continueStorageMove } = await import("./storage-move");
    // The first file and its thumbnail land; the second file's copy is refused.
    putsBeforeFailure = 2;
    const first = await continueStorageMove(scope.workspaceId);
    assert.equal(first?.done, false);
    assert.equal(first?.moved, 1);
    assert.match(first?.error ?? "", /refused access/);
    const half = await rows();
    for (const r of half) {
      // Each file is exactly where its row says, so it still opens.
      assert.ok(buckets[r.location].has(r.key), `${r.name} is in ${r.location}`);
    }
    assert.ok(!buckets.managed.has(keys[0]), "a moved file leaves AliOS storage");
    assert.ok(buckets.managed.has(keys[1]), "a file whose copy failed stays where it was");

    putsBeforeFailure = Infinity;
    const second = await continueStorageMove(scope.workspaceId);
    assert.deepEqual([second?.done, second?.moved, second?.total, second?.error], [true, 3, 3, null]);
    assert.equal(buckets.managed.size, 0, "nothing is left in AliOS storage");
    assert.equal(buckets.own.size, 4, "three files and one thumbnail");
    const { ownStorageOf } = await import("./storage");
    assert.equal((await ownStorageOf(scope.workspaceId))?.status, "active");
    // The thumbnail that was missing is dropped, so the original stands in for it.
    assert.equal((await rows()).find((r) => r.key === keys[1])?.thumbKey, null);
    // And once it's active, there's nothing to do.
    assert.equal(await continueStorageMove(scope.workspaceId), null);
  });

  test("files in the own bucket don't count toward the plan's storage", async () => {
    const { usage } = await import("./limits");
    assert.equal((await usage(scope)).storage, 0);
  });
});

describe("moving files back to AliOS storage", () => {
  test("files are copied back, the own bucket keeps its copies, and the bucket is forgotten", async () => {
    await connect("moving_out");
    const { uploadLocation, ownStorageOf } = await import("./storage");
    assert.equal(await uploadLocation(scope.workspaceId), "managed", "new uploads go to AliOS storage at once");
    const { continueStorageMove } = await import("./storage-move");
    const done = await continueStorageMove(scope.workspaceId);
    assert.equal(done?.done, true);
    assert.ok((await rows()).every((r) => r.location === "managed"));
    assert.equal(buckets.managed.size, 4);
    assert.equal(buckets.own.size, 4, "their bucket is theirs: nothing is deleted from it");
    assert.equal(await ownStorageOf(scope.workspaceId), null);
    const { usage } = await import("./limits");
    assert.ok((await usage(scope)).storage > 0, "back in AliOS storage, files count again");
  });
});

describe("deleting files", () => {
  test("each file is removed from the bucket that holds it", async () => {
    await seedFiles();
    await connect();
    const { continueStorageMove } = await import("./storage-move");
    putsBeforeFailure = 2;
    await continueStorageMove(scope.workspaceId);
    const { deleteFiles } = await import("./storage");
    await deleteFiles(await rows());
    assert.equal(buckets.managed.size, 0);
    assert.equal(buckets.own.size, 0);
  });
});

describe("where a bucket is", () => {
  test("each provider's endpoint comes from the fields it asks for, and nothing unsafe gets through", async () => {
    const { endpointFor } = await import("./storage");
    const hex = "0123456789abcdef0123456789abcdef";
    assert.deepEqual(endpointFor({ provider: "r2", region: "", accountId: hex }), { endpoint: `https://${hex}.r2.cloudflarestorage.com`, region: "auto" });
    assert.equal(endpointFor({ provider: "r2", region: "", accountId: "evil.com/x" }), null);
    assert.deepEqual(endpointFor({ provider: "s3", region: "eu-west-3" }), { endpoint: "https://s3.eu-west-3.amazonaws.com", region: "eu-west-3" });
    assert.equal(endpointFor({ provider: "s3", region: "eu-west-3.evil.com" }), null);
    assert.deepEqual(endpointFor({ provider: "b2", region: "eu-central-003" }), { endpoint: "https://s3.eu-central-003.backblazeb2.com", region: "eu-central-003" });
    assert.deepEqual(endpointFor({ provider: "wasabi", region: "eu-central-1" }), { endpoint: "https://s3.eu-central-1.wasabisys.com", region: "eu-central-1" });
    assert.deepEqual(endpointFor({ provider: "custom", region: "", endpoint: "https://s3.example.com" }), { endpoint: "https://s3.example.com", region: "us-east-1" });
    assert.equal(endpointFor({ provider: "custom", region: "", endpoint: "http://s3.example.com" }), null, "keys never go over plain http");
    assert.equal(endpointFor({ provider: "custom", region: "", endpoint: "https://user:pw@s3.example.com" }), null);
    assert.equal(endpointFor({ provider: "custom", region: "", endpoint: "https://s3.example.com/path" }), null);
  });
});
