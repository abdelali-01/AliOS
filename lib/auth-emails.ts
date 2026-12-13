import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { consumeEmailToken, createEmailToken } from "./email-tokens";
import { sendEmail, buddyNameFor } from "./email/send";
import { googleLinkedEmail, resetEmail, verifyEmail, welcomeEmail } from "./email/templates";
import { logAuthEvent } from "./auth-events";

type Person = { id: string; name: string; email: string };

/** Links in emails point at APP_URL, the address AliOS is served from. */
export function link(path: string) {
  return new URL(path, process.env.APP_URL || "http://localhost:3000").toString();
}

export async function sendVerificationEmail(user: Person) {
  const token = await createEmailToken(user.id, "verify");
  await sendEmail(user.email, verifyEmail({ name: user.name, url: link(`/verify-email/${token}`) }));
}

export async function sendPasswordResetEmail(user: Person) {
  const token = await createEmailToken(user.id, "reset");
  await sendEmail(user.email, resetEmail({ name: user.name, url: link(`/login/reset/${token}`) }));
  await logAuthEvent(user.id, "reset_link_sent");
}

/** Tells the owner that a Google account can now sign in to their account (P2.10), in case it wasn't them. */
export async function sendGoogleLinkedEmail(user: Person, googleEmail: string) {
  await sendEmail(user.email, googleLinkedEmail({ name: user.name, google: googleEmail, url: link("/settings/security") }));
}

/**
 * The buddy says hello once the address is confirmed (by the link, or by
 * signing up with Google). Once per person: the lifecycle_emails row is
 * written first, and removed again if sending fails. Never throws: a welcome
 * that didn't go mustn't break confirming.
 */
// scoped: the service's own email to a new account holder
export async function sendWelcomeEmail(user: Person) {
  const d = await db("system");
  const [row] = await d.insert(schema.lifecycleEmails).values({ userId: user.id, kind: "welcome" }).onConflictDoNothing().returning({ id: schema.lifecycleEmails.id });
  if (!row) return;
  try {
    await sendEmail(user.email, welcomeEmail({ name: user.name, buddy: await buddyNameFor(user.id), url: link }));
  } catch (e) {
    await d.delete(schema.lifecycleEmails).where(eq(schema.lifecycleEmails.id, row.id));
    console.error("Welcome email failed:", e instanceof Error ? e.message : e);
  }
}

/** Marks the address confirmed for the token's owner. Null if the token isn't good. */
export async function confirmEmail(token: string): Promise<string | null> {
  const userId = await consumeEmailToken(token, "verify");
  if (!userId) return null;
  const d = await db();
  await d.update(schema.users).set({ emailVerifiedAt: new Date() }).where(eq(schema.users.id, userId));
  await logAuthEvent(userId, "email_verified");
  const [user] = await d.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId));
  if (user) await sendWelcomeEmail(user);
  return userId;
}
