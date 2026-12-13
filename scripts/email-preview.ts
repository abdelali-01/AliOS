// Every AliOS email with sample facts, to look at and to test in real inboxes.
//
//   npm run email:preview                    writes .data/email-preview/ (index.html: light and dark side by side)
//   npm run email:preview -- --send a@b.c --env .env.cloudrun
//                                            also sends each one, subject marked [test], images attached inline
//   … --only welcome,reset                   sends just those
//
// Sending needs RESEND_API_KEY and MAIL_FROM (or SMTP_URL): from --env <file>
// (a git-ignored env file you already have) or this command's environment.
// Never put keys anywhere else. Without a provider, --send stops with an error.

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { renderEmail, type EmailContent } from "../lib/email/layout";
import * as tpl from "../lib/email/templates";

const arg = (flag: string) => {
  const i = process.argv.indexOf(flag);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const envFile = arg("--env");
if (envFile) process.loadEnvFile(envFile);

const root = resolve(__dirname, "..");
const out = join(root, ".data", "email-preview");
const url = (path: string) => new URL(path, process.env.APP_URL || "http://localhost:3000").toString();
const prices = { solo: "700 DA", pro: "1 500 DA", deadline: "31 December" };
const unsub = url("/unsubscribe/sample");
const payment = {
  name: "Amel Haddad",
  buddy: "Oli",
  ref: "AL-261206-7Q2F",
  plan: "Pro",
  seats: 3,
  billing: "Yearly",
  amount: "45 000 DA",
  paidOn: "6 Dec 2026",
  method: "manual" as const,
  reason: "The amount on the receipt is 4 500 DA, but the order is for 45 000 DA.",
  planUrl: url("/settings/plan"),
};

const EMAILS: [string, EmailContent][] = [
  ["verify", tpl.verifyEmail({ name: "Amel Haddad", url: url("/verify-email/sample") })],
  ["welcome", tpl.welcomeEmail({ name: "Amel Haddad", buddy: "Oli", url })],
  ["reset", tpl.resetEmail({ name: "Amel Haddad", url: url("/login/reset/sample") })],
  ["google-linked", tpl.googleLinkedEmail({ name: "Amel Haddad", google: "amel.haddad@gmail.com", url: url("/settings/security") })],
  ["team-invite", tpl.teamInviteEmail({ inviter: "Karim Benali", workspace: "Studio Atlas", url: url("/invite/sample"), days: 7 })],
  ["platform-invite", tpl.platformInviteEmail({ url: url("/join/sample"), date: "20 Dec 2026", offer: null })],
  ["platform-invite-offer", tpl.platformInviteEmail({ url: url("/join/sample"), date: "20 Dec 2026", offer: "3 months of Pro free" })],
  ["waitlist-invite", tpl.waitlistInviteEmail({ email: "amel.haddad@gmail.com", url: url("/join/sample"), date: "20 Dec 2026", offer: null, founder: { solo: "700 DA", pro: "1 500 DA", deadline: "31 Dec 2026" } })],
  ["waitlist-invite-offer", tpl.waitlistInviteEmail({ email: "amel.haddad@gmail.com", url: url("/join/sample"), date: "20 Dec 2026", offer: "3 months of Pro free", founder: { solo: "700 DA", pro: "1 500 DA", deadline: "31 Dec 2026" } })],
  ["waitlist-invite-later", tpl.waitlistInviteEmail({ email: "amel.haddad@gmail.com", url: url("/join/sample"), date: "20 Feb 2027", offer: null, founder: null })],
  ["trial-3d", tpl.lifecycleEmail({ kind: "trial-3d", name: "Amel Haddad", buddy: "Oli", planUrl: url("/settings/plan"), date: "9 December", prices, founderOpen: true, unsubscribeUrl: unsub })],
  ["trial-1d", tpl.lifecycleEmail({ kind: "trial-1d", name: "Amel Haddad", buddy: "Pixel", planUrl: url("/settings/plan"), date: "7 December", prices, founderOpen: false, unsubscribeUrl: unsub })],
  ["founder-28dec", tpl.lifecycleEmail({ kind: "founder-28dec", name: "Amel Haddad", buddy: "Oli", planUrl: url("/settings/plan"), date: "", prices, founderOpen: true, unsubscribeUrl: unsub })],
  ["founder-31dec", tpl.lifecycleEmail({ kind: "founder-31dec", name: "Amel Haddad", buddy: "Oli", planUrl: url("/settings/plan"), date: "", prices, founderOpen: true, unsubscribeUrl: unsub })],
  ["locked", tpl.lifecycleEmail({ kind: "locked", name: "Amel Haddad", buddy: "Oli", planUrl: url("/settings/plan"), date: "", prices, founderOpen: false })],
  ["payment-approved", tpl.paymentApprovedEmail(payment)],
  ["payment-rejected", tpl.paymentRejectedEmail(payment)],
];

/** The same email as dark-mode mail apps show it. */
const forceDark = (html: string) => html.replace("@media (prefers-color-scheme: dark)", "@media all");

mkdirSync(out, { recursive: true });
// Images from the repo, so the preview works without a running server.
const local = (html: string) => html.replaceAll(url("/email/"), "../../public/email/").replaceAll(url("/logo/"), "../../public/logo/");
for (const [name, content] of EMAILS) {
  const r = renderEmail(content, { oneClickUrl: content.unsubscribe ? url("/api/unsubscribe/sample") : undefined });
  writeFileSync(join(out, `${name}.html`), local(r.html));
  writeFileSync(join(out, `${name}.dark.html`), forceDark(local(r.html)));
  writeFileSync(join(out, `${name}.txt`), `Subject: ${r.subject}\n\n${r.text}\n`);
}

const gallery = `<!doctype html><html><head><meta charset="utf-8"><title>AliOS emails</title><style>
body { margin: 0; font: 14px/1.5 system-ui, sans-serif; background: #e9e7f5; color: #0f0e1a; }
header { padding: 20px 28px; background: #4f46e5; color: #fff; position: sticky; top: 0; z-index: 1; }
header h1 { margin: 0; font-size: 18px; } nav { margin-top: 8px; display: flex; flex-wrap: wrap; gap: 6px; }
nav a { color: #fff; background: rgb(255 255 255 / .14); padding: 3px 10px; border-radius: 99px; text-decoration: none; font-size: 12.5px; }
section { padding: 28px; border-bottom: 1px solid #d6d3ea; } h2 { margin: 0 0 4px; font-size: 16px; }
.sub { color: #6b6880; margin: 0 0 14px; } .row { display: flex; gap: 20px; flex-wrap: wrap; }
.frame { display: flex; flex-direction: column; gap: 6px; } .frame span { font-size: 12px; color: #6b6880; }
iframe { border: 0; border-radius: 12px; background: #fff; box-shadow: 0 1px 3px rgb(0 0 0 / .08); }
pre { white-space: pre-wrap; background: #fff; padding: 14px; border-radius: 12px; width: 360px; height: 760px; overflow: auto; margin: 0; font-size: 12px; }
</style></head><body><header><h1>AliOS emails · ${EMAILS.length}</h1><nav>${EMAILS.map(([n]) => `<a href="#${n}">${n}</a>`).join("")}</nav></header>
${EMAILS.map(
  ([n, c]) => `<section id="${n}"><h2>${c.subject}</h2><p class="sub">${c.preheader}</p><div class="row">
<div class="frame"><span>Light · 600px</span><iframe src="${n}.html" width="600" height="760"></iframe></div>
<div class="frame"><span>Dark · 600px</span><iframe src="${n}.dark.html" width="600" height="760"></iframe></div>
<div class="frame"><span>Phone · 375px</span><iframe src="${n}.html" width="375" height="760"></iframe></div>
<div class="frame"><span>Plain text</span><iframe src="${n}.txt" width="360" height="760"></iframe></div>
</div></section>`,
).join("\n")}</body></html>`;
writeFileSync(join(out, "index.html"), gallery);
console.log(`${EMAILS.length} emails → ${join(out, "index.html")}`);

const to = arg("--send");
if (process.argv.includes("--send")) {
  if (!to || !to.includes("@")) {
    console.error("✗ Say who gets them: --send you@example.com");
    process.exit(1);
  }
  const provider = process.env.RESEND_API_KEY ? "Resend" : process.env.SMTP_URL ? "SMTP" : null;
  if (!provider) {
    console.error("✗ Nothing was sent: no RESEND_API_KEY or SMTP_URL. Add --env .env.cloudrun (or another env file with them).");
    process.exit(1);
  }
  // --only verify,welcome sends just those.
  const only = arg("--only")?.split(",").map((n) => n.trim());
  const picked = only ? EMAILS.filter(([n]) => only.includes(n)) : EMAILS;
  if (!picked.length) {
    console.error(`✗ --only matched none of: ${EMAILS.map(([n]) => n).join(", ")}`);
    process.exit(1);
  }
  void (async () => {
    // The mailer is server-only; outside Next the marker module would throw, so load it the way the tests do.
    const { sendMail } = await import("../lib/mailer");
    console.log(`Sending ${picked.length} emails to ${to} through ${provider}, from ${process.env.MAIL_FROM ?? "the SMTP login"}…`);
    const failed: string[] = [];
    for (const [name, content] of picked) {
      const r = renderEmail(content, { images: "inline", oneClickUrl: content.unsubscribe ? url("/api/unsubscribe/sample") : undefined });
      const attachments = r.attachments?.map((a) => ({ ...a, path: join(root, a.path) }));
      try {
        await sendMail({ to, subject: `[test] ${r.subject}`, text: r.text, html: r.html, headers: r.headers, attachments });
        console.log(`  ✓ ${name}`);
      } catch (e) {
        failed.push(name);
        console.error(`  ✗ ${name}: ${e instanceof Error ? e.message : e}`);
      }
    }
    if (failed.length) {
      console.error(`✗ ${failed.length} of ${picked.length} failed.`);
      process.exit(1);
    }
    console.log(`✓ All ${picked.length} accepted by ${provider}. Check the inbox (and spam) of ${to}.`);
  })();
}
