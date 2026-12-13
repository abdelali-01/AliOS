import { before, test } from "node:test";
import assert from "node:assert/strict";
import { and, eq } from "drizzle-orm";
import type { TenantScope } from "./scope";

// A throwaway in-memory database with every migration applied. Set before the db module loads.
process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

let tokens: typeof import("./api-tokens");
let dbModule: typeof import("./db");
let owner: TenantScope;

before(async () => {
  dbModule = await import("./db");
  tokens = await import("./api-tokens");
  const d = await dbModule.db("system");
  const [user] = await d.insert(dbModule.schema.users).values({ email: "tokens@test.local", name: "Test", passwordHash: "x" }).returning();
  const { createPersonalWorkspace } = await import("./workspaces");
  owner = { workspaceId: await createPersonalWorkspace(d, user.id), userId: user.id };
});

const connect = () => tokens.createOAuthToken(owner, "Connector", "client-1", ["read"], "Claude");

test("a refresh token swaps for a new pair, and the old access token stops working", async () => {
  const first = await connect();
  const second = await tokens.refreshOAuthToken(first.refreshToken, "client-1");
  assert.ok(second);
  assert.equal(await tokens.verifyApiToken(first.token), null);
  assert.deepEqual((await tokens.verifyApiToken(second.token))?.scope, { ...owner, role: "owner" });
});

test("a retry just after the swap fails, but leaves the connection alone", async () => {
  const first = await connect();
  const second = await tokens.refreshOAuthToken(first.refreshToken, "client-1");
  assert.equal(await tokens.refreshOAuthToken(first.refreshToken, "client-1"), null);
  assert.ok(await tokens.verifyApiToken(second!.token));
});

test("an old refresh token used later ends the connection for whoever holds it", async () => {
  const first = await connect();
  const second = await tokens.refreshOAuthToken(first.refreshToken, "client-1");
  const d = await dbModule.db("system");
  const { apiTokens } = dbModule.schema;
  await d.update(apiTokens).set({ refreshedAt: new Date(Date.now() - 5 * 60_000) }).where(eq(apiTokens.tokenHash, tokens.hashToken(second!.token)));

  assert.equal(await tokens.refreshOAuthToken(first.refreshToken, "client-1"), null);
  assert.equal(await tokens.verifyApiToken(second!.token), null);
  assert.equal(await tokens.refreshOAuthToken(second!.refreshToken, "client-1"), null);
});

test("an expired refresh token, or another client's, doesn't work", async () => {
  const first = await connect();
  assert.equal(await tokens.refreshOAuthToken(first.refreshToken, "client-2"), null);
  const d = await dbModule.db("system");
  const { apiTokens } = dbModule.schema;
  await d.update(apiTokens).set({ refreshExpiresAt: new Date(Date.now() - 1000) }).where(eq(apiTokens.tokenHash, tokens.hashToken(first.token)));
  assert.equal(await tokens.refreshOAuthToken(first.refreshToken, "client-1"), null);
});

test("revoking everything cuts off every token and refresh token", async () => {
  const first = await connect();
  await tokens.revokeAllApiTokens(owner.userId);
  assert.equal(await tokens.verifyApiToken(first.token), null);
  assert.equal(await tokens.refreshOAuthToken(first.refreshToken, "client-1"), null);
});

test("a token stops working when its owner leaves the workspace it was made in", async () => {
  const d = await dbModule.db("system");
  const { users, workspaces, memberships } = dbModule.schema;
  const [u] = await d.insert(users).values({ email: "leaver@test.local", name: "Leaver", passwordHash: "x" }).returning();
  const [team] = await d.insert(workspaces).values({ name: "Team", kind: "team" }).returning();
  await d.insert(memberships).values({ workspaceId: team.id, userId: u.id });
  const token = await tokens.createApiToken({ workspaceId: team.id, userId: u.id }, "Laptop");
  assert.deepEqual((await tokens.verifyApiToken(token))?.scope, { workspaceId: team.id, userId: u.id, role: "member" });
  await d.delete(memberships).where(and(eq(memberships.workspaceId, team.id), eq(memberships.userId, u.id)));
  assert.equal(await tokens.verifyApiToken(token), null);
});
