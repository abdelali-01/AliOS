// The platform admin flag (P7.1): off for everyone, workspace roles don't
// grant it, and only the operator's script turns it on. The /admin pages are
// gated by requirePlatformAdmin (lib/auth.ts), which is checked in the browser.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const ids = { founder: "", owner: "" };

before(async () => {
  const { db, schema } = await import("./db");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [f] = await sys.insert(schema.users).values({ email: "founder@alios.test", name: "Founder", passwordHash: "x" }).returning();
  const [o] = await sys.insert(schema.users).values({ email: "owner@agency.test", name: "Owner", passwordHash: "x" }).returning();
  ids.founder = f.id;
  ids.owner = o.id;
  await createTeamWorkspace(o.id, "Agency"); // owner of a workspace: still not a platform admin
});

describe("platform admin", () => {
  test("an admin without 2FA must set it up before the console", async () => {
    const { db, schema } = await import("./db");
    const { eq } = await import("drizzle-orm");
    const { adminNeedsTwoFactor, setPlatformAdmin } = await import("./platform-admin");
    const sys = await db("system");
    const [a] = await sys.insert(schema.users).values({ email: "admin2fa@alios.test", name: "Admin", passwordHash: "x" }).returning();
    assert.equal(await adminNeedsTwoFactor(a.id), false, "not an admin: 2FA is optional");
    await setPlatformAdmin("admin2fa@alios.test", "admin");
    assert.equal(await adminNeedsTwoFactor(a.id), true);
    await sys.update(schema.users).set({ totpEnabled: true }).where(eq(schema.users.id, a.id));
    assert.equal(await adminNeedsTwoFactor(a.id), false);
    await setPlatformAdmin("admin2fa@alios.test", null);
  });

  test("nobody is a platform admin by default, workspace owners included", async () => {
    const { isPlatformAdmin } = await import("./platform-admin");
    assert.equal(await isPlatformAdmin(ids.founder), false);
    assert.equal(await isPlatformAdmin(ids.owner), false);
    assert.equal(await isPlatformAdmin("00000000-0000-0000-0000-000000000000"), false);
  });

  test("the operator's script turns it on for one account, and off again", async () => {
    const { isPlatformAdmin, setPlatformAdmin } = await import("./platform-admin");
    assert.equal(await setPlatformAdmin(" Founder@ALIOS.test ", "admin"), true);
    assert.equal(await isPlatformAdmin(ids.founder), true);
    assert.equal(await isPlatformAdmin(ids.owner), false, "only that account");
    assert.equal(await setPlatformAdmin("nobody@alios.test", "admin"), false, "no account, nothing granted");
    assert.equal(await setPlatformAdmin("founder@alios.test", null), true);
    assert.equal(await isPlatformAdmin(ids.founder), false);
  });

  test("signing up can't make you one", async () => {
    // The signup insert names its columns (app/actions/auth.ts): extra form fields never reach the flag.
    const { db, schema } = await import("./db");
    const { isPlatformAdmin } = await import("./platform-admin");
    const [u] = await (await db("system")).insert(schema.users).values({ email: "new@x.test", name: "New", passwordHash: "x" }).returning();
    assert.equal(u.adminRole, null);
    assert.equal(await isPlatformAdmin(u.id), false);
  });

  test("only an owner changes roles, never their own, and never leaves the console without an owner", async () => {
    const { setAdminRole, setPlatformAdmin, platformRole, listAdmins } = await import("./platform-admin");
    const { listAudit } = await import("./admin-audit");
    const why = "New support person starting today";
    await setPlatformAdmin("founder@alios.test", "owner");
    const founder = { id: ids.founder, email: "founder@alios.test" };
    const agency = { id: ids.owner, email: "owner@agency.test" };

    await assert.rejects(setAdminRole(founder, ids.owner, "admin", "short"), /10 characters/, "a reason is required");
    await setAdminRole(founder, ids.owner, "admin", why);
    assert.equal(await platformRole(ids.owner), "admin");
    const [entry] = await listAudit({ targetId: ids.owner, limit: 1 });
    assert.deepEqual([entry.action, entry.actorEmail, entry.reason, entry.detail?.to], ["admin.grant", "founder@alios.test", why, "admin"]);

    // An admin can't grant, change or revoke anyone, and nothing is logged for the attempt.
    const { db, schema } = await import("./db");
    const [n] = await (await db("system")).insert(schema.users).values({ email: "third@x.test", name: "Third", passwordHash: "x" }).returning();
    await assert.rejects(setAdminRole(agency, n.id, "admin", why), /Only an owner/);
    await assert.rejects(setAdminRole(agency, ids.founder, null, why), /Only an owner/);
    assert.equal(await platformRole(n.id), null);
    assert.equal(await platformRole(ids.founder), "owner");
    assert.equal((await listAudit({ targetId: n.id })).length, 0, "a refused change leaves no log entry");

    await assert.rejects(setAdminRole(founder, ids.founder, null, why), /your own role/, "no self-change");
    assert.equal(await platformRole(ids.founder), "owner");

    // Promote, then the other owner may demote the first; the last owner stays.
    await setAdminRole(founder, ids.owner, "owner", why);
    await setAdminRole(agency, ids.founder, "admin", why);
    assert.deepEqual((await listAdmins()).map((a) => [a.email, a.role]), [["owner@agency.test", "owner"], ["founder@alios.test", "admin"]]);
    await assert.rejects(setAdminRole(founder, ids.owner, null, why), /Only an owner/);
    await setAdminRole(agency, ids.founder, null, why);
    assert.equal(await platformRole(ids.founder), null);
    assert.equal((await listAudit({ targetId: ids.founder, limit: 1 }))[0].action, "admin.revoke");
  });
});
