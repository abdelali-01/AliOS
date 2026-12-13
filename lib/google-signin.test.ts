// Sign in with Google (P2.10): the ID token check, who a Google account is in
// AliOS (known, linked by a verified email, or new), and that the last way in
// can't be unlinked.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
process.env.SESSION_PASSWORD ??= randomBytes(32).toString("base64");

const CLIENT = "client-123.apps.googleusercontent.com";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const NOW = Date.UTC(2026, 10, 25, 12);

function token(claims: Record<string, unknown>, { kid = "k1", key = privateKey } = {}) {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = enc({ alg: "RS256", kid, typ: "JWT" });
  const body = enc({ iss: "https://accounts.google.com", aud: CLIENT, exp: NOW / 1000 + 3600, nonce: "n1", sub: "g-1", email: "Ali@Example.test", email_verified: true, name: "Ali", ...claims });
  const sig = sign("RSA-SHA256", Buffer.from(`${head}.${body}`), key).toString("base64url");
  return `${head}.${body}.${sig}`;
}

const claims = (over: Partial<{ sub: string; email: string; emailVerified: boolean; name: string }> = {}) => ({ sub: "g-1", email: "x@x.test", emailVerified: true, name: "X", authTime: null, ...over });

describe("the ID token check", () => {
  test("a token signed by Google's key, for this app, with our nonce, passes", async () => {
    const { verifyIdToken } = await import("./google-signin");
    const c = verifyIdToken(token({}), { nonce: "n1", keys: [jwk], clientId: CLIENT, now: NOW });
    assert.equal(c.sub, "g-1");
    assert.equal(c.email, "ali@example.test", "lowercased");
    assert.equal(c.emailVerified, true);
  });

  test("anything else is refused", async () => {
    const { verifyIdToken } = await import("./google-signin");
    const check = (t: string, nonce = "n1") => () => verifyIdToken(t, { nonce, keys: [jwk], clientId: CLIENT, now: NOW });
    const other = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
    assert.throws(check(token({}, { key: other })), /signature/, "signed by another key");
    assert.throws(check(token({}, { kid: "nope" })), /key/, "unknown key id");
    assert.throws(check(token({ aud: "someone-else" })), /audience/, "for another app");
    assert.throws(check(token({ iss: "https://evil.test" })), /issuer/, "not from Google");
    assert.throws(check(token({ exp: NOW / 1000 - 3600 })), /Expired/, "expired");
    assert.throws(check(token({}), "other-nonce"), /nonce/, "replayed into another flow");
    const [h, , s] = token({}).split(".");
    const forged = Buffer.from(JSON.stringify({ iss: "https://accounts.google.com", aud: CLIENT, exp: NOW / 1000 + 3600, nonce: "n1", sub: "admin", email: "a@a.test" })).toString("base64url");
    assert.throws(check(`${h}.${forged}.${s}`), /signature/, "claims changed after signing");
  });

  test("the return path after confirming stays on AliOS", async () => {
    const { safeNext } = await import("./google-signin");
    assert.equal(safeNext("/settings/claude"), "/settings/claude");
    assert.equal(safeNext("/oauth/consent?client_id=x"), "/oauth/consent?client_id=x");
    assert.equal(safeNext("//evil.test/settings/"), undefined);
    assert.equal(safeNext("https://evil.test"), undefined);
    assert.equal(safeNext("/money"), undefined);
  });
});

describe("who a Google account is", () => {
  let existing = "";
  before(async () => {
    const { db, schema } = await import("./db");
    const [u] = await (await db("system")).insert(schema.users).values({ email: "owner@agency.test", name: "Owner", passwordHash: "x", totpEnabled: true }).returning();
    existing = u.id;
  });

  test("a new verified email makes an account: no password, email confirmed, a personal workspace and a trial", async () => {
    const { resolveGoogleUser } = await import("./google-signin");
    const { db, schema } = await import("./db");
    const { eq } = await import("drizzle-orm");
    const r = await resolveGoogleUser(claims({ sub: "g-new", email: "new@x.test", name: "New Person" }));
    assert.ok(r.ok && r.how === "created");
    if (!r.ok) return;
    assert.equal(r.user.passwordHash, null);
    assert.ok(r.user.emailVerifiedAt);
    const d = await db("system");
    const ms = await d.select().from(schema.memberships).where(eq(schema.memberships.userId, r.user.id));
    assert.equal(ms.length, 1, "one personal workspace");
    const [u] = await d.select().from(schema.users).where(eq(schema.users.id, r.user.id));
    assert.ok(u.trialEndsAt, "the trial trigger ran");
  });

  test("the same Google account signs in to the same account afterwards", async () => {
    const { resolveGoogleUser } = await import("./google-signin");
    const first = await resolveGoogleUser(claims({ sub: "g-new", email: "new@x.test" }));
    assert.ok(first.ok && first.how === "known");
    // Even after the Google email changes: the subject is the key, never the email.
    const moved = await resolveGoogleUser(claims({ sub: "g-new", email: "renamed@x.test" }));
    assert.ok(moved.ok && moved.how === "known" && first.ok && moved.user.id === first.user.id);
  });

  test("a verified email links to the account that has it, and keeps its 2FA", async () => {
    const { resolveGoogleUser } = await import("./google-signin");
    const r = await resolveGoogleUser(claims({ sub: "g-owner", email: "OWNER@agency.test" }));
    assert.ok(r.ok && r.how === "linked");
    if (!r.ok) return;
    assert.equal(r.user.id, existing);
    assert.equal(r.user.totpEnabled, true, "the code is still asked");
  });

  test("an unverified Google email never links and never creates", async () => {
    const { resolveGoogleUser } = await import("./google-signin");
    const { db, schema } = await import("./db");
    const before = (await (await db("system")).select().from(schema.users)).length;
    const r = await resolveGoogleUser(claims({ sub: "g-attacker", email: "owner@agency.test", emailVerified: false }));
    assert.deepEqual(r, { ok: false, reason: "unverified" });
    const r2 = await resolveGoogleUser(claims({ sub: "g-attacker2", email: "fresh@x.test", emailVerified: false }));
    assert.equal(r2.ok, false);
    assert.equal((await (await db("system")).select().from(schema.users)).length, before);
  });

  test("linking from Security refuses a Google account that belongs to someone else", async () => {
    const { linkGoogle } = await import("./google-signin");
    assert.equal(await linkGoogle(existing, claims({ sub: "g-new" })), "taken");
    assert.equal(await linkGoogle(existing, claims({ sub: "g-owner" })), "already");
  });

  test("Google can't be unlinked when it's the only way in; it can once a password exists", async () => {
    const { resolveGoogleUser, signInMethods, unlinkIdentity } = await import("./google-signin");
    const { db, schema } = await import("./db");
    const { eq } = await import("drizzle-orm");
    const r = await resolveGoogleUser(claims({ sub: "g-only", email: "only@x.test" }));
    assert.ok(r.ok);
    if (!r.ok) return;
    const m = await signInMethods(r.user.id);
    assert.equal(m.password, false);
    assert.equal(await unlinkIdentity(r.user.id, m.identities[0].id), "last");
    await (await db("system")).update(schema.users).set({ passwordHash: "scrypt$a$b" }).where(eq(schema.users.id, r.user.id));
    assert.equal(await unlinkIdentity(r.user.id, m.identities[0].id), "unlinked");
    assert.equal(await unlinkIdentity(r.user.id, m.identities[0].id), "missing");
  });

  test("an account without a password never matches one", async () => {
    const { verifyPassword } = await import("./crypto");
    assert.equal(await verifyPassword("anything", null), false);
  });
});
