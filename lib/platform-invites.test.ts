// Waitlist CSV import and admin invites (P7.10): the import adds each email
// once and is logged; an invite skips existing accounts, emails a link that
// works for INVITE_DAYS, and signing up with the invited email applies its offer.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.SMTP_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;
const admin = { id: "", email: "founder@alios.test" };
let offerId = "";

/** Runs `fn` and returns the invite links the mailer printed meanwhile, by email. */
async function linksSentDuring(fn: () => Promise<unknown>) {
  const out: string[] = [];
  const log = console.log;
  console.log = (...args: unknown[]) => void out.push(args.join(" "));
  try {
    await fn();
  } finally {
    console.log = log;
  }
  const links = new Map<string, string>();
  for (const m of out.join("\n").matchAll(/email to (\S+): [^\n]*\n[\s\S]*?\/join\/([A-Za-z0-9_-]+)/g)) links.set(m[1], m[2]);
  return links;
}

before(async () => {
  const { db, schema } = await import("./db");
  const sys = await db("system");
  const [f] = await sys.insert(schema.users).values({ email: admin.email, name: "Founder", passwordHash: "x", adminRole: "owner" }).returning();
  admin.id = f.id;
  await sys.insert(schema.users).values({ email: "taken@x.test", name: "Taken", passwordHash: "x" });
  const { createOffer } = await import("./offers");
  offerId = (await createOffer(admin, { name: "Launch 60", kind: "trial_days", value: 60 })).id;
});

describe("waitlist import", () => {
  test("a CSV adds each email once, and the import is logged", async () => {
    const { importWaitlistCsv } = await import("./waitlist");
    const { listAudit } = await import("./admin-audit");
    const csv = 'name,email\n"Nour","NOUR@x.test"\nSami,sami@x.test\nnot an email\nsami@x.test\n';
    assert.deepEqual(await importWaitlistCsv(admin, csv, "mystore"), { found: 2, added: 2 });
    assert.deepEqual(await importWaitlistCsv(admin, "sami@x.test, lina@x.test", "event-1"), { found: 2, added: 1 });
    await assert.rejects(importWaitlistCsv(admin, "nothing here", "mystore"), /Pick a CSV/);
    await assert.rejects(importWaitlistCsv(admin, "a@x.test", "bad source!"), /Name the source/);
    const [entry] = await listAudit({ action: "waitlist", limit: 1 });
    assert.deepEqual(entry.detail, { source: "event-1", found: 2, added: 1 });
  });
});

describe("admin invites", () => {
  test("invites skip accounts and non-emails, and email a working link", async () => {
    const { sendInvites, inviteByToken, listInvites } = await import("./platform-invites");
    let result!: Awaited<ReturnType<typeof sendInvites>>;
    const links = await linksSentDuring(async () => (result = await sendInvites(admin, ["Nour@x.test", "taken@x.test", "nope", "nour@x.test"], offerId)));
    assert.deepEqual(result, { sent: ["nour@x.test"], hasAccount: ["taken@x.test"], invalid: ["nope"] });
    const token = links.get("nour@x.test")!;
    assert.ok(token, "the email carries the link");
    assert.equal((await inviteByToken(token))?.email, "nour@x.test");
    assert.equal(await inviteByToken(token, new Date(Date.now() + 15 * DAY)), null, "and not after 14 days");
    assert.equal((await listInvites()).find((r) => r.invite.email === "nour@x.test")?.state, "sent");
  });

  test("a new invite or a resend replaces the old link; a revoked one is dead", async () => {
    const { sendInvites, resendInvite, revokeInvite, inviteByToken, listInvites } = await import("./platform-invites");
    const first = await linksSentDuring(() => sendInvites(admin, ["sami@x.test"], null));
    const second = await linksSentDuring(() => sendInvites(admin, ["sami@x.test"], null));
    assert.equal(await inviteByToken(first.get("sami@x.test")!), null);
    const live = await inviteByToken(second.get("sami@x.test")!);
    assert.ok(live);
    const third = await linksSentDuring(() => resendInvite(admin, live.id));
    assert.equal(await inviteByToken(second.get("sami@x.test")!), null);
    assert.ok(await inviteByToken(third.get("sami@x.test")!));
    await revokeInvite(admin, live.id);
    assert.equal(await inviteByToken(third.get("sami@x.test")!), null);
    assert.equal((await listInvites()).find((r) => r.invite.id === live.id)?.state, "revoked");
  });

  test("signing up with the invited email applies its offer and marks it joined; another email gets nothing", async () => {
    const { db, schema } = await import("./db");
    const { createPersonalWorkspace } = await import("./workspaces");
    const { sendInvites, acceptPlatformInvite, listInvites } = await import("./platform-invites");
    const links = await linksSentDuring(() => sendInvites(admin, ["lina@x.test"], offerId));
    const token = links.get("lina@x.test")!;
    const sys = await db("system");
    const signUp = async (email: string) => {
      const [u] = await sys.insert(schema.users).values({ email, name: email, passwordHash: "x" }).returning();
      const ws = await sys.transaction((tx) => createPersonalWorkspace(tx, u.id));
      return { user: { id: u.id, email }, ws };
    };
    const stranger = await signUp("other@x.test");
    assert.equal(await acceptPlatformInvite(token, stranger.user, stranger.ws), false);
    const lina = await signUp("lina@x.test");
    const now = new Date();
    assert.equal(await acceptPlatformInvite(token, lina.user, lina.ws, now), true);
    const [sub] = await sys.select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${lina.ws})`));
    assert.ok(sub.trialEndsAt! >= new Date(now.getTime() + 60 * DAY - 1000), "the 60-day trial");
    const [redemption] = await sys.select().from(schema.offerRedemptions).where(eq(schema.offerRedemptions.workspaceId, lina.ws));
    assert.equal(redemption.source, "invite");
    const row = (await listInvites()).find((r) => r.invite.email === "lina@x.test")!;
    assert.deepEqual([row.state, row.invite.acceptedUserId], ["joined", lina.user.id]);
    assert.equal(await acceptPlatformInvite(token, lina.user, lina.ws), false, "a link works once");
  });

  test("inviting the waitlist skips accounts and live invites", async () => {
    const { inviteWaitlist } = await import("./platform-invites");
    const { addWaitlistEmails } = await import("./waitlist");
    await addWaitlistEmails(["taken@x.test", "fresh@x.test"]);
    // On the waitlist: nour (live invite), sami (revoked), lina (joined), taken (account), fresh.
    let result!: Awaited<ReturnType<typeof inviteWaitlist>>;
    await linksSentDuring(async () => (result = await inviteWaitlist(admin, null)));
    assert.deepEqual(result.sent.sort(), ["fresh@x.test", "sami@x.test"]);
  });
});
