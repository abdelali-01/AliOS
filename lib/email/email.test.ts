// AliOS emails (docs/ux-rules.md §22): the layout, the plain-text part, the
// unsubscribe link and its one-click route, reminders that respect it, and
// the welcome that goes once.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";

process.env.PGLITE_DIR = "memory://";
// Plans, trials and locks are the hosted service's (lib/edition.ts): test them as hosted.
process.env.BILLING_MODE ??= "free";
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;
delete process.env.SMTP_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
process.env.APP_URL = "https://app.example.test";

/** What the mailer printed while fn ran (no provider is set, so it logs the plain-text part). */
async function logged(fn: () => Promise<unknown>) {
  const lines: string[] = [];
  const log = console.log;
  console.log = (...args: unknown[]) => void lines.push(args.join(" "));
  try {
    await fn();
  } finally {
    console.log = log;
  }
  return lines.join("\n");
}

describe("the layout", () => {
  test("HTML and plain text carry the same heading, button link and buddy", async () => {
    const { renderEmail } = await import("./layout");
    const { welcomeEmail } = await import("./templates");
    const r = renderEmail(welcomeEmail({ name: "Amel Haddad", buddy: "Pixel", url: (p) => `https://app.example.test${p}` }));
    assert.equal(r.subject, "Welcome to AliOS, Amel");
    assert.match(r.html, /<h1[^>]*>You&#39;re in, Amel!<\/h1>/);
    assert.match(r.html, /href="https:\/\/app\.example\.test\/"/);
    assert.match(r.html, /src="https:\/\/app\.example\.test\/email\/oli-hello\.png"[^>]*alt="Pixel, from AliOS"/);
    assert.match(r.html, /<v:roundrect/, "Outlook gets a real button");
    assert.match(r.text, /^You're in, Amel!/);
    assert.match(r.text, /https:\/\/app\.example\.test\/leads/);
    assert.match(r.text, /Glad you're here,\nPixel/);
    assert.equal(r.headers, undefined, "nothing to unsubscribe from");
  });

  test("what people typed is escaped", async () => {
    const { renderEmail } = await import("./layout");
    const { teamInviteEmail } = await import("./templates");
    const r = renderEmail(teamInviteEmail({ inviter: `<img src=x onerror=alert(1)>`, workspace: `"Studio" & Co`, url: "https://app.example.test/invite/t", days: 7 }));
    assert.doesNotMatch(r.html, /<img src=x/);
    assert.match(r.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(r.html, /&quot;Studio&quot; &amp; Co/);
  });

  test("security emails have no sign-off; the buddy covers its eyes on a reset", async () => {
    const { renderEmail } = await import("./layout");
    const { resetEmail } = await import("./templates");
    const r = renderEmail(resetEmail({ name: "Amel", url: "https://app.example.test/login/reset/t" }));
    assert.match(r.html, /oli-hands\.png/);
    assert.doesNotMatch(r.html, /oli-hands-color\.png/, "no sign-off face");
  });

  test("inline images for test sends", async () => {
    const { renderEmail } = await import("./layout");
    const { verifyEmail } = await import("./templates");
    const r = renderEmail(verifyEmail({ name: "Amel", url: "https://x.test/v" }), { images: "inline" });
    assert.match(r.html, /src="cid:oli-smile"/);
    assert.deepEqual(r.attachments?.map((a) => a.contentId).sort(), ["oli-smile", "oli-smile-color"], "the footer mark reuses the sign-off face; no logo files");
  });
});

describe("reminder emails can be stopped", () => {
  const ids = { amel: "", sara: "" };
  before(async () => {
    const { db, schema } = await import("@/lib/db");
    const { createPersonalWorkspace } = await import("@/lib/workspaces");
    const sys = await db("system");
    for (const who of ["amel", "sara"] as const) {
      const [u] = await sys.insert(schema.users).values({ email: `${who}@x.test`, name: who, passwordHash: "x", emailVerifiedAt: new Date() }).returning();
      await sys.transaction((tx) => createPersonalWorkspace(tx, u.id));
      ids[who] = u.id;
    }
  });

  test("a token names its user; a changed one names nobody", async () => {
    const { unsubscribeToken, userFromToken } = await import("./unsubscribe");
    const token = unsubscribeToken(ids.amel);
    assert.equal(userFromToken(token), ids.amel);
    assert.equal(userFromToken(token.replace(ids.amel, ids.sara)), null, "someone else's id with Amel's signature");
    assert.equal(userFromToken(`${ids.amel}.${"A".repeat(43)}`), null);
    assert.equal(userFromToken("nonsense"), null);
  });

  test("reminders carry the link and one-click headers; the read-only email doesn't", async () => {
    const { lifecycleMail } = await import("@/lib/lifecycle");
    const founder = { endsAt: new Date("2026-12-31T23:59:59+01:00"), prices: { solo: 700, pro: 1500 } };
    const to = { id: ids.amel, email: "amel@x.test", name: "Amel", trialEndsAt: new Date("2026-12-13T10:00:00Z") };
    const reminder = lifecycleMail("trial-3d", to, founder, new Date("2026-12-10T09:00:00Z"));
    assert.match(reminder.html, /https:\/\/app\.example\.test\/unsubscribe\//);
    assert.match(reminder.headers?.["List-Unsubscribe"] ?? "", /^<https:\/\/app\.example\.test\/api\/unsubscribe\/.+>$/);
    assert.equal(reminder.headers?.["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
    const locked = lifecycleMail("locked", to, founder, new Date("2026-12-10T09:00:00Z"));
    assert.equal(locked.headers, undefined);
    assert.doesNotMatch(locked.html, /unsubscribe/);
  });

  test("the one-click POST stops them, and the cron then skips that person's reminders only", async () => {
    const { db, schema } = await import("@/lib/db");
    const { unsubscribeToken, remindersOn } = await import("./unsubscribe");
    const { POST } = await import("@/app/api/unsubscribe/[token]/route");
    const { sendLifecycleEmails } = await import("@/lib/lifecycle");

    const bad = await POST(new Request("https://x.test", { method: "POST" }), { params: Promise.resolve({ token: `${ids.amel}.forged` }) } as never);
    assert.equal(bad.status, 404);
    assert.equal(await remindersOn(ids.amel), true);

    const ok = await POST(new Request("https://x.test", { method: "POST" }), { params: Promise.resolve({ token: unsubscribeToken(ids.amel) }) } as never);
    assert.equal(ok.status, 200);
    assert.equal(await remindersOn(ids.amel), false);
    assert.equal(await remindersOn(ids.sara), true);

    const sys = await db("system");
    const now = new Date("2026-12-10T09:00:00Z");
    await sys.update(schema.subscriptions).set({ status: "trialing", trialEndsAt: new Date(now.getTime() + 2 * 86_400_000) });
    const out = await logged(async () => assert.equal(await sendLifecycleEmails(now), 1, "Sara only"));
    assert.match(out, /email to sara@x\.test/);
    assert.doesNotMatch(out, /amel@x\.test/);

    // Locked is about the account: it still goes to Amel.
    await sys.update(schema.subscriptions).set({ status: "locked", trialEndsAt: null }).where(eq(schema.subscriptions.userId, ids.amel));
    const locked = await logged(() => sendLifecycleEmails(new Date("2027-01-05T09:00:00Z")));
    assert.match(locked, /email to amel@x\.test: Your AliOS workspace is read-only/);
  });
});

describe("the waitlist's invite", () => {
  test("someone on the waitlist gets the pass; anyone else the plain invite", async () => {
    const { addWaitlistEmails } = await import("@/lib/waitlist");
    const { sendInvites } = await import("@/lib/platform-invites");
    const { db, schema } = await import("@/lib/db");
    const sys = await db("system");
    const [admin] = await sys.insert(schema.users).values({ email: "boss@x.test", name: "Boss", passwordHash: "x", emailVerifiedAt: new Date() }).returning();
    await addWaitlistEmails(["early@x.test"]);
    const out = await logged(() => sendInvites({ id: admin.id, email: admin.email, name: admin.name } as never, ["early@x.test", "late@x.test"], null));
    assert.match(out, /email to early@x\.test: Your spot in AliOS is ready/);
    assert.match(out, /EARLY ACCESS PASS \(early@x\.test\)\n- Free trial: 30 days/);
    assert.match(out, /email to late@x\.test: You're invited to AliOS/);
  });

  test("the pass lists only what's true: no founder line once the window closed", async () => {
    const { renderEmail } = await import("./layout");
    const { waitlistInviteEmail } = await import("./templates");
    const r = renderEmail(waitlistInviteEmail({ email: "a@x.test", url: "https://x.test/join/t", date: "20 Feb 2027", offer: null, founder: null }));
    assert.match(r.text, /Free trial: 30 days/);
    assert.doesNotMatch(r.text, /Founder price/);
  });
});

describe("links in emails land on the public address", () => {
  test("an invite link opened behind Cloud Run (request.url is 0.0.0.0:8080) goes to APP_URL's sign-up", async () => {
    const { GET } = await import("@/app/join/[token]/route");
    const res = await GET(new Request("http://0.0.0.0:8080/join/nope") as never, { params: Promise.resolve({ token: "nope" }) } as never);
    assert.equal(res.headers.get("location"), "https://app.example.test/signup?invite=expired");
  });

  test("one month is said as one month", async () => {
    const { describeOffer } = await import("@/lib/offers");
    assert.equal(describeOffer({ kind: "free_period", plan: "solo", value: 1, months: null }), "1 month of Solo free");
    assert.equal(describeOffer({ kind: "free_period", plan: "solo", value: 3, months: null }), "3 months of Solo free");
    assert.equal(describeOffer({ kind: "percent_off", plan: null, value: 20, months: 1 }), "20% off for 1 month");
  });
});

describe("the welcome email", () => {
  test("goes once, after the address is confirmed", async () => {
    const { db, schema } = await import("@/lib/db");
    const { sendWelcomeEmail } = await import("@/lib/auth-emails");
    const sys = await db("system");
    const [u] = await sys.insert(schema.users).values({ email: "nadia@x.test", name: "Nadia Amrani", passwordHash: "x", emailVerifiedAt: new Date() }).returning();
    const first = await logged(() => sendWelcomeEmail(u));
    assert.match(first, /email to nadia@x\.test: Welcome to AliOS, Nadia/);
    assert.equal(await logged(() => sendWelcomeEmail(u)), "", "not twice");
  });
});
