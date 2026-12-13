import "server-only";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import { founderWindow } from "./founder";
import type { FounderWindow } from "./founder-rules";
import { sendMail } from "./mailer";
import { link } from "./auth-emails";
import { formatMoney } from "./format";
import { buddyName } from "./buddy/name";
import { renderEmail } from "./email/layout";
import { lifecycleEmail } from "./email/templates";
import { unsubscribeOneClickUrl, unsubscribePageUrl } from "./email/unsubscribe";
import { selfHosted } from "./edition";

// Lifecycle emails (launch B8): the few emails that keep a trial from ending
// by surprise. Reminders (REMINDER_KINDS) carry an unsubscribe link and skip
// people who stopped them (user_settings.reminder_emails_off_at). The cron job (app/api/cron/rules) calls
// sendLifecycleEmails; each kind goes to a person at most once
// (lifecycle_emails is unique on user and kind), so a second run sends nothing.

const { users, subscriptions, lifecycleEmails, userSettings } = schema;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const LIFECYCLE_KINDS = ["trial-3d", "trial-1d", "founder-28dec", "founder-31dec", "locked"] as const;
export type LifecycleKind = (typeof LIFECYCLE_KINDS)[number];

type SubFacts = { status: string; trialEndsAt: Date | null; founderAt: Date | null };

/**
 * Which emails are due for one subscription now, before checking what was
 * already sent. A founder reminder goes only to someone who hasn't paid yet
 * (trialing or locked), and only while the window is open; on the last day
 * only the last-day one goes.
 */
export function dueKinds(sub: SubFacts, founder: FounderWindow, now: Date): LifecycleKind[] {
  const out: LifecycleKind[] = [];
  const left = sub.status === "trialing" && sub.trialEndsAt ? sub.trialEndsAt.getTime() - now.getTime() : null;
  if (left !== null && left > 0) {
    if (left <= DAY) out.push("trial-1d");
    else if (left <= 3 * DAY) out.push("trial-3d");
  }
  if (sub.status === "locked") out.push("locked");
  const unpaid = !sub.founderAt && (sub.status === "trialing" || sub.status === "locked");
  const until = founder.endsAt.getTime() - now.getTime();
  if (unpaid && until > 0) {
    // 31 Dec from the morning (the deadline is 23:59), 28 Dec before that.
    if (until <= 18 * HOUR) out.push("founder-31dec");
    else if (until <= 4 * DAY) out.push("founder-28dec");
  }
  return out;
}

const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Africa/Algiers" });

/** Reminders people can stop from the email; "locked" is about the account itself and always goes. */
export const REMINDER_KINDS: readonly LifecycleKind[] = ["trial-3d", "trial-1d", "founder-28dec", "founder-31dec"];

/** The email for one kind: HTML and plain text, with an unsubscribe link on reminders when the person is known. */
export function lifecycleMail(kind: LifecycleKind, to: { id?: string; email: string; name: string; trialEndsAt: Date | null; buddy?: string | null }, founder: FounderWindow, now: Date) {
  const prices = { solo: formatMoney(founder.prices.solo ?? 0, "DZD"), pro: formatMoney(founder.prices.pro ?? 0, "DZD"), deadline: day(founder.endsAt) };
  const canStop = !!to.id && REMINDER_KINDS.includes(kind);
  const content = lifecycleEmail({
    kind,
    name: to.name,
    buddy: buddyName(to.buddy),
    planUrl: link("/settings/plan/plans"),
    date: to.trialEndsAt ? day(to.trialEndsAt) : "",
    prices,
    founderOpen: now < founder.endsAt,
    unsubscribeUrl: canStop ? unsubscribePageUrl(to.id!) : undefined,
  });
  return { to: to.email, ...renderEmail(content, { oneClickUrl: canStop ? unsubscribeOneClickUrl(to.id!) : undefined }) };
}

/**
 * Sends what's due to every confirmed, unblocked account, once per kind.
 * The row is written first, so two runs at once can't both send; if sending
 * fails the row is removed and the next run tries again. Returns how many went.
 */
// scoped: the service's own emails to account holders, about their own subscription
export async function sendLifecycleEmails(now = new Date()) {
  // Trials, founder prices and locks are the hosted service's: a self-hosted server sends none (lib/edition.ts).
  if (selfHosted()) return 0;
  const d = await db("system");
  const founder = await founderWindow();
  const people = await d
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      status: subscriptions.status,
      trialEndsAt: subscriptions.trialEndsAt,
      founderAt: subscriptions.founderAt,
      buddy: userSettings.buddyName,
      remindersOffAt: userSettings.reminderEmailsOffAt,
    })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.userId))
    .leftJoin(userSettings, eq(userSettings.userId, users.id))
    .where(and(isNotNull(users.emailVerifiedAt), isNull(users.blockedAt)));
  let sent = 0;
  for (const p of people) {
    for (const kind of dueKinds(p, founder, now)) {
      if (p.remindersOffAt && REMINDER_KINDS.includes(kind)) continue;
      const [row] = await d.insert(lifecycleEmails).values({ userId: p.id, kind, sentAt: now }).onConflictDoNothing().returning({ id: lifecycleEmails.id });
      if (!row) continue;
      try {
        await sendMail(lifecycleMail(kind, p, founder, now));
        sent++;
      } catch (e) {
        await d.delete(lifecycleEmails).where(eq(lifecycleEmails.id, row.id));
        console.error(`[lifecycle] ${kind} email failed:`, e instanceof Error ? e.message : e);
      }
    }
  }
  return sent;
}
