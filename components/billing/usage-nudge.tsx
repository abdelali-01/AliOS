import { requireWorkspace } from "@/lib/auth";
import { usageNow } from "@/lib/billing";
import { planOf, planState, subscriptionLimits } from "@/lib/subscriptions";
import { formatBytes } from "@/lib/files";
import { nextPlan, PLANS, share } from "@/lib/plans";
import { canSeeMoney } from "@/lib/team";
import { t } from "@/lib/i18n";
import { NudgeBanner } from "./nudge-banner";

/**
 * A heads-up before a limit is hit (P5.9): from 80% of open projects or files,
 * on the page where they're used. Hidden for the week once dismissed; at 100%
 * the upgrade dialog takes over when something is refused.
 */
export async function UsageNudge({ limit }: { limit: "projects" | "storage" }) {
  const { scope } = await requireWorkspace();
  const [{ terms: sub, coveredBy }, u] = await Promise.all([planState(scope), usageNow(scope)]);
  const l = subscriptionLimits(sub);
  const used = limit === "projects" ? u.openProjects : u.storage;
  const max = limit === "projects" ? l.projects : l.storage;
  const ratio = share(used, max);
  if (ratio < 0.8) return null;
  const plan = coveredBy ? t("plan.teamPool", { team: coveredBy.name }) : PLANS[planOf(sub)].name;
  // A covered personal workspace has nothing to upgrade: room comes from the team's seats.
  const next = coveredBy ? null : nextPlan(planOf(sub));
  const title =
    limit === "projects"
      ? t(ratio >= 1 ? "nudge.projectsFull" : "nudge.projectsNear", { used, max, plan })
      : t(ratio >= 1 ? "nudge.storageFull" : "nudge.storageNear", { used: formatBytes(used), max: formatBytes(max), plan });
  const body = next ? t(limit === "projects" ? "nudge.projectsNext" : "nudge.storageNext", { plan: PLANS[next].name }) : t(limit === "projects" ? "nudge.projectsFree" : "nudge.storageFree");
  return <NudgeBanner id={`${scope.workspaceId}-${limit}`} full={ratio >= 1} title={title} body={body} upgrade={Boolean(next) && canSeeMoney(scope.role)} />;
}
