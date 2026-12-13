import "server-only";

// Sends AliOS's emails: every one is HTML with a plain-text part, built by
// lib/email (layout + templates, docs/ux-rules.md §22). Three ways, first one
// set wins:
// - RESEND_API_KEY: Resend's HTTP API. The only one that works on Cloudflare
//   Workers, which can't open SMTP connections.
// - SMTP_URL: any SMTP host (Gmail app passwords, Brevo…), on Node servers.
// - neither (local runs, the demo): the plain-text part is printed to the
//   server log, so every flow still works end to end.

export type Mail = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  headers?: Record<string, string>;
  /** Images shown inline by Content-ID (test sends before the images are deployed). */
  attachments?: { filename: string; path: string; contentId: string }[];
};

type Transport = { sendMail(m: Record<string, unknown>): Promise<unknown> };
let transport: Promise<Transport> | undefined;

async function smtp(url: string): Promise<Transport> {
  const nodemailer = (await import("nodemailer")).default;
  return nodemailer.createTransport(url);
}

/** Who emails come from: MAIL_FROM, or the SMTP login with the app's name. */
function from(url?: string) {
  if (process.env.MAIL_FROM) return process.env.MAIL_FROM;
  const user = url ? decodeURIComponent(new URL(url).username || "") : "";
  return user.includes("@") ? `AliOS <${user}>` : "AliOS <no-reply@localhost>";
}

/** Attachments as Resend wants them: the bytes in base64. Only test sends use them, so fs loads only then. */
async function inlineFiles(files: NonNullable<Mail["attachments"]>) {
  const { readFile } = await import("node:fs/promises");
  return Promise.all(files.map(async (a) => ({ filename: a.filename, content: (await readFile(a.path)).toString("base64"), content_id: a.contentId })));
}

async function resend(key: string, mail: Mail) {
  if (!process.env.MAIL_FROM) throw new Error("Set MAIL_FROM to an address on the domain verified in Resend.");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.MAIL_FROM,
      to: [mail.to],
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      headers: mail.headers,
      attachments: mail.attachments ? await inlineFiles(mail.attachments) : undefined,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

export async function sendMail(mail: Mail): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (key) return resend(key, mail);
  const url = process.env.SMTP_URL;
  if (!url) {
    if (process.env.NODE_ENV === "production") console.warn("Neither RESEND_API_KEY nor SMTP_URL is set: this email was only written to the log.");
    console.log(`\n--- email to ${mail.to}: ${mail.subject}\n${mail.text}\n---\n`);
    return;
  }
  transport ??= smtp(url);
  await (await transport).sendMail({
    from: from(url),
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    headers: mail.headers,
    attachments: mail.attachments?.map((a) => ({ filename: a.filename, path: a.path, cid: a.contentId })),
  });
}
