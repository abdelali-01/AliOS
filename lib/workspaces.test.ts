import { before, test } from "node:test";
import assert from "node:assert/strict";
import { and, eq } from "drizzle-orm";

// A throwaway in-memory database with every migration applied. Set before the db module loads.
process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

type W = typeof import("./workspaces");
type T = typeof import("./email-tokens");
let ws: W;
let tokens: T;
let d: Awaited<ReturnType<typeof import("./db").db>>;
let schema: typeof import("./db").schema;

async function person(email: string) {
  const [u] = await d.insert(schema.users).values({ email, name: email, passwordHash: "x" }).returning();
  const [s] = await d.insert(schema.authSessions).values({ userId: u.id, expiresAt: new Date(Date.now() + 3600_000) }).returning();
  return { userId: u.id, sessionId: s.id };
}

before(async () => {
  const mod = await import("./db");
  d = await mod.db();
  schema = mod.schema;
  ws = await import("./workspaces");
  tokens = await import("./email-tokens");
});

test("a person with no workspace gets a personal one, once, and the session remembers it", async () => {
  const a = await person("ws-a@test.local");
  const [first, second] = await Promise.all([ws.resolveWorkspace(a.userId, a.sessionId, null), ws.resolveWorkspace(a.userId, a.sessionId, null)]);
  assert.equal(first.id, second.id);
  assert.equal(first.kind, "personal");
  assert.equal(first.role, "owner");
  assert.equal((await ws.listMyWorkspaces(a.userId)).length, 1);
  const row = await d.query.authSessions.findFirst({ where: (s, { eq }) => eq(s.id, a.sessionId) });
  assert.equal(row?.workspaceId, first.id);
});

test("switching works only into a workspace you're a member of", async () => {
  const a = await person("ws-b@test.local");
  const b = await person("ws-c@test.local");
  const mine = await ws.createPersonalWorkspace(d, a.userId);
  const theirs = await ws.createPersonalWorkspace(d, b.userId);
  const [team] = await d.insert(schema.workspaces).values({ name: "Team", kind: "team", createdBy: a.userId }).returning();
  await d.insert(schema.memberships).values({ workspaceId: team.id, userId: a.userId, role: "admin" });

  assert.equal((await ws.resolveWorkspace(a.userId, a.sessionId, null)).id, mine, "personal first");
  assert.equal(await ws.switchSessionWorkspace(a.userId, a.sessionId, team.id), true);
  assert.equal((await ws.resolveWorkspace(a.userId, a.sessionId, team.id)).role, "admin");
  assert.equal(await ws.switchSessionWorkspace(a.userId, a.sessionId, theirs), false, "not a member");
  assert.equal((await ws.resolveWorkspace(a.userId, a.sessionId, theirs)).id, mine, "a session pointing elsewhere falls back");
});

test("removing someone from a workspace moves their session back to their personal one", async () => {
  const a = await person("ws-d@test.local");
  const mine = await ws.createPersonalWorkspace(d, a.userId);
  const [team] = await d.insert(schema.workspaces).values({ name: "Gone", kind: "team" }).returning();
  await d.insert(schema.memberships).values({ workspaceId: team.id, userId: a.userId });
  await ws.switchSessionWorkspace(a.userId, a.sessionId, team.id);
  await d.delete(schema.memberships).where(and(eq(schema.memberships.workspaceId, team.id), eq(schema.memberships.userId, a.userId)));
  assert.equal((await ws.resolveWorkspace(a.userId, a.sessionId, team.id)).id, mine);
});

test("email tokens work once, for their purpose only, and a new one retires the old", async () => {
  const a = await person("tok@test.local");
  const first = await tokens.createEmailToken(a.userId, "reset");
  const second = await tokens.createEmailToken(a.userId, "reset");
  assert.equal(await tokens.consumeEmailToken(first, "reset"), null, "retired by the newer link");
  assert.equal(await tokens.consumeEmailToken(second, "verify"), null, "wrong purpose");
  assert.equal(await tokens.consumeEmailToken(second, "reset"), a.userId);
  assert.equal(await tokens.consumeEmailToken(second, "reset"), null, "single use");
  assert.equal(await tokens.consumeEmailToken("not a token", "reset"), null);
});

test("an expired token doesn't work", async () => {
  const a = await person("old@test.local");
  const token = await tokens.createEmailToken(a.userId, "verify");
  await d.update(schema.emailTokens).set({ expiresAt: new Date(Date.now() - 1000) });
  assert.equal(await tokens.consumeEmailToken(token, "verify"), null);
});
