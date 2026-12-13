import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { acceptPlatformInvite } from "./platform-invites";
import { recordReferral } from "./referrals";
import { claimCampaign } from "./campaigns";
import { SYSTEM_OFFERS } from "./offers";
import { requestInfo } from "./request-info";
import { isPeriod, isPlanId, type Period, type PlanId } from "./plans";

// What a new account brings with it from the link that led here (P7.10, P7.11,
// launch B1 and B5): an admin's invite (and its offer), a campaign link or a
// person's referral link (and their offers), and what the landing passed on
// (the plan and period picked, where the visit came from). Each link's route,
// or proxy.ts for the landing, sets a cookie; whichever way they sign up
// (password or Google, with the email link in between), claimSignupPerks reads
// them once the account and its personal workspace exist, applies what's due,
// records where the account came from, and clears them.

export const INVITE_COOKIE = "alios_invite";
export const REFERRAL_COOKIE = "alios_ref";
export const CAMPAIGN_COOKIE = "alios_campaign";
export const INTENT_COOKIE = "alios_intent";
export const PERK_COOKIE_DAYS = 14;

/** The cookie a link sets: http-only, this site only, for PERK_COOKIE_DAYS. */
export const perkCookie = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge: PERK_COOKIE_DAYS * 86_400 };

/** What the landing passes to /signup, kept in INTENT_COOKIE: ?plan=pro&period=year&src=landing&utm_source=ig. */
export type Intent = { plan: PlanId | null; period: Period | null; src: string | null; utm: Record<string, string> };

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
const TAG = /^[\w.\-+ ]{1,80}$/;

/** Reads the landing's parameters, keeping only known keys and plain values. Null when there's nothing to keep. */
export function parseIntent(params: URLSearchParams): Intent | null {
  const plan = params.get("plan");
  const period = params.get("period");
  const src = params.get("src");
  const utm: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const v = params.get(key);
    if (v && TAG.test(v)) utm[key] = v;
  }
  const intent: Intent = { plan: isPlanId(plan) ? plan : null, period: isPeriod(period) ? period : null, src: src && /^[a-z0-9-]{1,32}$/.test(src) ? src : null, utm };
  return intent.plan || intent.period || intent.src || Object.keys(utm).length ? intent : null;
}

/** The source to store: invite, campaign:<slug>, referral, waitlist, landing or direct, in that order of precedence. */
export function signupSource(got: { invite: boolean; campaign: string | null; referral: boolean; waitlist: boolean; src: string | null }) {
  if (got.invite) return "invite";
  if (got.campaign) return `campaign:${got.campaign}`;
  if (got.referral) return "referral";
  if (got.waitlist) return "waitlist";
  return got.src === "landing" ? "landing" : "direct";
}

/** The new account's personal workspace (created with it). */
// scoped: the new account's own workspace, by its creator
async function personalWorkspaceOf(userId: string) {
  const d = await db("system");
  const [ws] = await d.select({ id: schema.workspaces.id }).from(schema.workspaces).where(and(eq(schema.workspaces.createdBy, userId), eq(schema.workspaces.kind, "personal")));
  return ws?.id ?? null;
}

/**
 * The waitlist's 30 days are set by the database when the account's first
 * workspace is made (migration 0020); this records them as an offer, so Oli
 * announces them with where they came from (launch B3).
 */
// scoped: the service records an offer on the new account's own workspace, from the waitlist the account's email is on
async function recordWaitlistTrial(email: string, workspaceId: string, userId: string) {
  const d = await db("system");
  const [hit] = await d.select({ source: schema.waitlistEmails.source }).from(schema.waitlistEmails).where(eq(schema.waitlistEmails.email, email.toLowerCase()));
  if (!hit) return false;
  await d.insert(schema.offerRedemptions).values({ workspaceId, offerId: SYSTEM_OFFERS.waitlist, source: "waitlist", sourceLabel: hit.source, appliedBy: userId });
  return true;
}

/** A one-way hash of where the sign-up came from, to spot someone referring themselves (B4). */
export function fingerprint(ip: string | null, userAgent: string | null) {
  return ip ? createHash("sha256").update(`${ip}|${userAgent ?? ""}`).digest("hex") : null;
}

/** Applies what the browser carries and records where the account came from. Never fails the sign-up. */
export async function claimSignupPerks(user: { id: string; email: string }) {
  const jar = await cookies();
  const invite = jar.get(INVITE_COOKIE)?.value;
  const ref = jar.get(REFERRAL_COOKIE)?.value;
  const campaign = jar.get(CAMPAIGN_COOKIE)?.value;
  const rawIntent = jar.get(INTENT_COOKIE)?.value;
  const intent = rawIntent ? parseIntent(new URLSearchParams(rawIntent)) : null;
  const got = { invite: false, campaign: null as string | null, referral: false, waitlist: false, src: intent?.src ?? null };
  const step = async (what: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (err) {
      console.error(`Couldn't apply the sign-up ${what}:`, err);
    }
  };
  try {
    const workspaceId = await personalWorkspaceOf(user.id);
    if (workspaceId) {
      if (invite) await step("invite", async () => void (got.invite = await acceptPlatformInvite(invite, user, workspaceId)));
      if (campaign) await step("campaign link", async () => void (got.campaign = await claimCampaign(campaign, user, workspaceId)));
      if (ref && !got.campaign) await step("referral", async () => void (got.referral = await recordReferral(ref, user, workspaceId)));
      await step("waitlist trial", async () => void (got.waitlist = await recordWaitlistTrial(user.email, workspaceId, user.id)));
    }
    const { ip, userAgent } = await requestInfo();
    // scoped: the new account's own row, written once at sign-up
    await (await db("system"))
      .update(schema.users)
      .set({
        signupSource: signupSource(got),
        intendedPlan: intent?.plan ?? null,
        intendedPeriod: intent?.period ?? null,
        signupUtm: intent && Object.keys(intent.utm).length ? intent.utm : null,
        signupFingerprint: fingerprint(ip, userAgent),
      })
      .where(eq(schema.users.id, user.id));
  } catch (err) {
    console.error("Couldn't record where the sign-up came from:", err);
  } finally {
    for (const name of [INVITE_COOKIE, REFERRAL_COOKIE, CAMPAIGN_COOKIE, INTENT_COOKIE]) if (jar.get(name)) jar.delete(name);
  }
}

/** The plan and period this person picked on the landing, to preselect at their first checkout. */
// scoped: one person's own row
export async function landingIntent(userId: string): Promise<{ plan: PlanId | null; period: Period | null }> {
  const [u] = await (await db("system")).select({ plan: schema.users.intendedPlan, period: schema.users.intendedPeriod }).from(schema.users).where(eq(schema.users.id, userId));
  return { plan: isPlanId(u?.plan) ? u.plan : null, period: isPeriod(u?.period) ? u.period : null };
}
