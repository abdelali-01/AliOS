// "Confirm it's you" (sudo): password plus a code from the authenticator app,
// or the password alone for an account without 2FA (optional since 2026-12-06),
// so a person who skipped 2FA can still reach Security and turn it on.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

describe("confirm it's you", () => {
  test("without 2FA the password alone is enough; a wrong one is refused", async () => {
    const { db, schema } = await import("./db");
    const { hashPassword } = await import("./crypto");
    const { checkSudoCredentials } = await import("./sudo-check");
    const [u] = await (await db("system")).insert(schema.users).values({ email: "nocode@x.test", name: "No Code", passwordHash: await hashPassword("right-password-1") }).returning();
    assert.equal(await checkSudoCredentials(u.id, "right-password-1", ""), "ok");
    assert.equal(await checkSudoCredentials(u.id, "wrong-password-1", ""), "password");
  });

  test("with 2FA a code is still required", async () => {
    const { db, schema } = await import("./db");
    const { eq } = await import("drizzle-orm");
    const { hashPassword, encrypt } = await import("./crypto");
    const { generateSecret } = await import("otplib");
    const { checkSudoCredentials } = await import("./sudo-check");
    const sys = await db("system");
    const [u] = await sys.insert(schema.users).values({ email: "withcode@x.test", name: "With Code", passwordHash: await hashPassword("right-password-2") }).returning();
    await sys.update(schema.users).set({ totpEnabled: true, totpSecret: encrypt(generateSecret()) }).where(eq(schema.users.id, u.id));
    assert.equal(await checkSudoCredentials(u.id, "right-password-2", ""), "code");
    assert.equal(await checkSudoCredentials(u.id, "right-password-2", "000000"), "code");
    assert.equal(await checkSudoCredentials(u.id, "wrong-password-2", "000000"), "password");
  });
});
