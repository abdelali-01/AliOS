// Self-hosted AliOS (lib/edition.ts): with BILLING_MODE unset, nothing is sold,
// so there's no trial, no plan limit and no lock, the plan and earn settings
// are hidden, Oli doesn't sell, and no trial emails go out. The hosted rules
// themselves are tested with BILLING_MODE set (limits, subscriptions, team…).
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
delete process.env.BILLING_MODE; // self-hosted
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

let me: TenantScope;

/** Puts this person's subscription in a state that locks a hosted workspace. */
async function setSub(values: { status: string; trialEndsAt?: Date | null }) {
  const { db, schema } = await import("./db");
  await (await db("system")).update(schema.subscriptions).set(values).where(eq(schema.subscriptions.userId, me.userId));
}

before(async () => {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email: "me@selfhosted.test", name: "Me", passwordHash: "x" }).returning();
  me = { workspaceId: await sys.transaction((tx) => createPersonalWorkspace(tx, u.id)), userId: u.id, role: "owner" };
});

describe("which edition", () => {
  test("self-hosted unless BILLING_MODE is live or free", async () => {
    const { selfHosted } = await import("./edition");
    const saved = process.env.BILLING_MODE;
    try {
      for (const [mode, expected] of [[undefined, true], ["", true], ["off", true], ["free", false], ["live", false]] as const) {
        if (mode === undefined) delete process.env.BILLING_MODE;
        else process.env.BILLING_MODE = mode;
        assert.equal(selfHosted(), expected, `BILLING_MODE=${mode}`);
      }
    } finally {
      if (saved === undefined) delete process.env.BILLING_MODE;
      else process.env.BILLING_MODE = saved;
    }
  });

  test("sign-up legal links: hosted defaults, self-hosted only when both are set", async () => {
    const { legalLinks } = await import("./edition");
    const saved = { mode: process.env.BILLING_MODE, terms: process.env.TERMS_URL, privacy: process.env.PRIVACY_URL };
    const set = (k: string, v: string | undefined) => (v === undefined ? delete process.env[k] : (process.env[k] = v));
    try {
      set("TERMS_URL", undefined); set("PRIVACY_URL", undefined);
      set("BILLING_MODE", undefined);
      assert.equal(legalLinks(), null, "self-hosted shows no line by default");
      set("TERMS_URL", "https://example.test/terms");
      assert.equal(legalLinks(), null, "one link alone is not enough");
      set("PRIVACY_URL", "https://example.test/privacy");
      assert.deepEqual(legalLinks(), { terms: "https://example.test/terms", privacy: "https://example.test/privacy" });
      set("TERMS_URL", undefined); set("PRIVACY_URL", undefined);
      set("BILLING_MODE", "live");
      assert.deepEqual(legalLinks(), { terms: "https://get.abdelalidev.com/terms", privacy: "https://get.abdelalidev.com/privacy" });
    } finally {
      set("BILLING_MODE", saved.mode); set("TERMS_URL", saved.terms); set("PRIVACY_URL", saved.privacy);
    }
  });
});

describe("no trial, no lock", () => {
  test("an ended trial or a locked row still reads as active, with no end date", async () => {
    const { planState, workspaceStanding } = await import("./subscriptions");
    const { isLockedOut, bannerTone } = await import("./standing");
    const now = new Date();
    for (const values of [{ status: "trialing", trialEndsAt: new Date(now.getTime() - 86_400_000) }, { status: "locked" }]) {
      await setSub(values);
      const { terms } = await planState(me, now);
      assert.equal(terms.status, "active");
      assert.equal(terms.trialEndsAt, null);
      assert.equal(terms.currentPeriodEnd, null);
      assert.equal(isLockedOut(terms, now), false);
      const info = await workspaceStanding(me, now);
      assert.equal(info.daysLeft, null);
      assert.equal(bannerTone(info), null, "no trial or lock banner");
    }
  });

  test("the database keeps writing even when the row says locked", async () => {
    const { db, schema } = await import("./db");
    const { isWorkspaceLocked } = await import("./team");
    await setSub({ status: "locked" });
    assert.equal(await isWorkspaceLocked(me.workspaceId), false);
    const [task] = await (await db(me)).insert(schema.tasks).values({ workspaceId: me.workspaceId, ownerId: me.userId, title: "Still writable" }).returning();
    assert.equal(task.title, "Still writable");
  });
});

describe("no limits", () => {
  test("more open projects than any plan allows", async () => {
    const { instantiateProject } = await import("./project-process");
    const { limitsOf } = await import("./limits");
    for (let i = 1; i <= 12; i++) await instantiateProject(me, { name: `Project ${i}`, kind: "client" });
    const { limits } = await limitsOf(me);
    assert.ok(limits.projects >= 1_000_000 && limits.library && limits.ai);
    assert.ok(Number.isFinite(limits.storage), "numbers, so they survive JSON");
  });
});

describe("nothing sold", () => {
  test("Plan and Earn settings are hidden", async () => {
    const { settingsGroupsFor } = await import("./settings-sections");
    const ids = (hosted: boolean) => settingsGroupsFor("team", true, hosted).map((g) => g.id);
    assert.ok(ids(true).includes("plan") && ids(true).includes("earn"));
    assert.ok(!ids(false).includes("plan") && !ids(false).includes("earn"));
  });

  test("Oli doesn't ask for feedback to the service, invite friends or sell plans", async () => {
    const { pickScene } = await import("./buddy/scenes");
    const ctx = {
      daysActive: 30,
      calm: false,
      partnerTotal: 20,
      offer: { id: "o", text: "1 month free", source: "promo" },
      secure: { totp: true, passkeys: 1, google: false, password: true },
      usage: { limit: "projects" as const, pct: 1 },
      canGrow: true,
      canManage: true,
      claude: true,
      calendar: null,
      invited: 0,
      daysSinceFeedback: null,
    };
    const now = new Date();
    assert.equal(pickScene(ctx, {}, now), "partner", "hosted: celebrates first");
    assert.equal(pickScene({ ...ctx, selfHosted: true }, {}, now), null, "self-hosted: none of these apply");
    assert.equal(pickScene({ ...ctx, selfHosted: true, claude: false }, {}, now), "connect", "useful suggestions still play");
  });

  test("no trial or founder emails", async () => {
    const { sendLifecycleEmails } = await import("./lifecycle");
    await setSub({ status: "trialing", trialEndsAt: new Date(Date.now() + 86_400_000) });
    assert.equal(await sendLifecycleEmails(), 0);
  });
});
