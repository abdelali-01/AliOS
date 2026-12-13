import { requireWorkspace } from "@/lib/auth";
import { canSeeMoney } from "@/lib/team";
import { getUserSettings } from "@/lib/user-settings";
import { checklistFacts } from "@/lib/data-onboarding";
import { checklist } from "@/lib/onboarding";
import { SetupCard } from "./setup-card";

/** Home's setup card (P8.1): computed from real data, gone once hidden or celebrated. */
export async function SetupCardSection() {
  const { workspace, scope } = await requireWorkspace();
  const { onboarding } = await getUserSettings(scope.userId);
  if (onboarding.checklistDismissedAt || onboarding.celebratedAt) return null;
  const facts = await checklistFacts(scope, { team: workspace.kind === "team", canManage: canSeeMoney(workspace.role) });
  return <SetupCard items={checklist(facts)} later={onboarding.later ?? []} />;
}

/** Whether Home keeps a column for the card (decided before the card's data is read). */
export function setupShown(onboarding: { checklistDismissedAt?: string; celebratedAt?: string }) {
  return !onboarding.checklistDismissedAt && !onboarding.celebratedAt;
}
