import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import type { TenantScope } from "./scope";
import { pickScene, suggestionsResting, type SceneCtx, type SceneId } from "./buddy/scenes";
import { signInMethods } from "./google-signin";
import { listApiTokens } from "./api-tokens";
import type { UserSettings } from "./db/schema";
import { googleConfigured } from "./google";
import { usageNow } from "./billing";
import { planOf, planState, subscriptionLimits } from "./subscriptions";
import { nextPlan, share } from "./plans";
import { canSeeMoney } from "./team";
import { formatBytes } from "./files";
import { myReferrals, referralCodeFor, referralSettings } from "./referrals";
import { commissionAccessFor } from "./creator-codes";
import { unseenOffers } from "./offers";
import { link } from "./auth-emails";
import { lastFeedbackAt } from "./feedback";
import { selfHosted } from "./edition";

// What Oli's scenes need to decide (lib/buddy/scenes.ts) and what the chosen
// card shows (components/buddy/scene). Built on the server for the app layout;
// only the one scene that plays is sent to the browser.

export type SceneData =
  | { id: "partner"; total: number }
  | { id: "offer"; offerId: string; text: string; source: string }
  | { id: "secure"; google: boolean }
  | { id: "limit"; limit: "projects" | "storage"; used: string; max: string; pct: number }
  | { id: "connect"; to: "claude" | "calendar" }
  | { id: "invite"; url: string; monthly: number; yearly: number }
  | { id: "feedback" };

const DAY = 86_400_000;

/**
 * The scene to play for this person in this workspace now, with its card's
 * data, or null. Two steps: celebrations and the resting rule first (three
 * cheap reads), and only if a suggestion could play, the rest.
 */
// scoped: the person's own account row (when they joined); everything else goes through scoped helpers
export async function sceneFor(scope: TenantScope, settings: Pick<UserSettings, "buddyCalm" | "buddyScenes" | "googleRefreshToken">, now = new Date()): Promise<SceneData | null> {
  const state = settings.buddyScenes ?? {};
  const [access, offers] = await Promise.all([commissionAccessFor(scope.userId), unseenOffers(scope)]);
  // What the workspace got is money business: in a team, its owners and admins hear about it.
  const offer = canSeeMoney(scope.role) ? (offers[0] ?? null) : null;
  const partnerTotal = access && !access.celebratedAt ? access.totalPct : null;
  if (partnerTotal === null && !offer && suggestionsResting(state, settings.buddyCalm, now)) return null;

  const d = await db("system");
  const [[me], methods, tokens, plan, usage, refs, lastFeedback] = await Promise.all([
    d.select({ createdAt: schema.users.createdAt }).from(schema.users).where(eq(schema.users.id, scope.userId)),
    signInMethods(scope.userId),
    listApiTokens(scope),
    planState(scope),
    usageNow(scope),
    myReferrals(scope.userId),
    lastFeedbackAt(scope.userId),
  ]);
  const limits = subscriptionLimits(plan.terms);
  const projects = share(usage.openProjects, limits.projects);
  const storage = share(usage.storage, limits.storage);
  const fuller = projects >= storage ? "projects" : "storage";
  const ctx: SceneCtx = {
    daysActive: me ? Math.floor((now.getTime() - me.createdAt.getTime()) / DAY) : 0,
    calm: settings.buddyCalm,
    partnerTotal,
    offer: offer ? { id: offer.id, text: offer.text, source: offer.sourceText } : null,
    secure: { totp: methods.totp, passkeys: methods.passkeys, google: methods.identities.length > 0, password: methods.password },
    // Room comes from the team when a team covers this workspace: nothing to upgrade here.
    usage: plan.coveredBy ? null : { limit: fuller, pct: Math.max(projects, storage) },
    // A team can add seats; a personal plan grows only if there's a bigger one.
    canGrow: plan.kind === "team" || nextPlan(planOf(plan.terms)) !== null,
    canManage: canSeeMoney(scope.role),
    claude: tokens.length > 0,
    calendar: googleConfigured() ? Boolean(settings.googleRefreshToken) : null,
    invited: refs.joined,
    daysSinceFeedback: lastFeedback ? Math.floor((now.getTime() - lastFeedback.getTime()) / DAY) : null,
    selfHosted: selfHosted(),
  };
  const id: SceneId | null = pickScene(ctx, state, now);
  switch (id) {
    case null:
      return null;
    case "partner":
      return { id, total: ctx.partnerTotal! };
    case "offer":
      return { id, offerId: ctx.offer!.id, text: ctx.offer!.text, source: ctx.offer!.source };
    case "secure":
      // Google sign-in skips our codes: the account rests on Google alone.
      return { id, google: ctx.secure.google && !ctx.secure.password };
    case "limit":
      return fuller === "projects"
        ? { id, limit: fuller, used: String(usage.openProjects), max: String(limits.projects), pct: projects }
        : { id, limit: fuller, used: formatBytes(usage.storage), max: formatBytes(limits.storage), pct: storage };
    case "connect":
      return { id, to: !ctx.claude ? "claude" : "calendar" };
    case "invite": {
      const [code, rules] = await Promise.all([referralCodeFor(scope.userId), referralSettings()]);
      if (!rules.monthlyRewardMonths && !rules.yearlyRewardMonths) return null;
      return { id, url: link(`/r/${code}`), monthly: rules.monthlyRewardMonths, yearly: rules.yearlyRewardMonths };
    }
    case "feedback":
      return { id };
  }
}
