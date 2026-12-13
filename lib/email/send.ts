import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { buddyName } from "@/lib/buddy/name";
import { sendMail } from "@/lib/mailer";
import { renderEmail, type EmailContent } from "./layout";

/** Renders one email (HTML + plain text) and sends it. */
export async function sendEmail(to: string, content: EmailContent, opts: { oneClickUrl?: string } = {}) {
  const r = renderEmail(content, opts);
  await sendMail({ to, subject: r.subject, text: r.text, html: r.html, headers: r.headers });
}

/** The name this person gave their buddy, or Oli. */
// scoped: account-level setting of the person the email goes to
export async function buddyNameFor(userId: string) {
  const d = await db("system");
  const [row] = await d.select({ name: schema.userSettings.buddyName }).from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
  return buddyName(row?.name);
}
