import { Suspense } from "react";
import { RotateCcw } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { listMyWorkspaces } from "@/lib/workspaces";
import { listMembers, WORKSPACE_COLORS, canManage } from "@/lib/team";
import { listDeletedWorkspaces } from "@/lib/workspace-lifecycle";
import { formatMoney } from "@/lib/format";
import { PLANS } from "@/lib/plans";
import { planOf, planState } from "@/lib/subscriptions";
import { standingInfo } from "@/lib/standing";
import { restoreDeletedWorkspace, switchWorkspace, updateWorkspace } from "@/app/actions/workspaces";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { CreateTeamButton } from "@/components/billing/create-team-dialog";
import { DeleteWorkspace } from "@/components/delete-workspace";
import { Banner } from "@/components/ui/banner";
import { FieldGroup, SettingsHeader } from "@/components/ui/field-group";
import { Pill } from "@/components/ui/pill";
import { t } from "@/lib/i18n";
import { FormSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: t("team.workspaces.metaTitle") };

// Your workspaces (Ali, 2026-11-25): switch, rename, start a team workspace
// (each is its own Team plan, paid), delete one you own, and bring a deleted
// one back within 30 days. The personal workspace stays for as long as the account.
export default function WorkspacesPage({ searchParams }: PageProps<"/settings/workspaces">) {
  return (
    <>
      <SettingsHeader title={t("team.workspaces.title")} description={t("team.workspaces.description")} />
      <Suspense fallback={<FormSkeleton />}>
        <Workspaces searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function ColorPicker({ current }: { current: string }) {
  return (
    <fieldset>
      <legend className="label">{t("team.workspaces.color")}</legend>
      <div className="flex flex-wrap gap-2">
        {WORKSPACE_COLORS.map((c) => (
          <label key={c} className="cursor-pointer">
            <input type="radio" name="color" value={c} defaultChecked={c === current} className="peer sr-only" />
            <span aria-hidden className="block size-8 rounded-full ring-offset-2 ring-offset-surface peer-checked:ring-2 peer-checked:ring-ink peer-focus-visible:ring-2 peer-focus-visible:ring-primary" style={{ background: c }} />
            <span className="sr-only">{c}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

async function Workspaces({ searchParams }: { searchParams: PageProps<"/settings/workspaces">["searchParams"] }) {
  const [{ user, workspace }, sp] = await Promise.all([requireWorkspace(), searchParams]);
  const [mine, deleted, members] = await Promise.all([listMyWorkspaces(user.id), listDeletedWorkspaces(user.id), workspace.kind === "team" ? listMembers(workspace.id) : Promise.resolve([])]);
  const manager = canManage(workspace.role);
  // Each workspace's own plan, side by side (Personal on Pro, a team on Team), and who pays for it.
  const plans = Object.fromEntries(
    await Promise.all(
      mine.map(async (w) => {
        const now = new Date();
        const { terms, coveredBy } = await planState({ workspaceId: w.id, userId: user.id, role: w.role }, now);
        const info = standingInfo(terms, now);
        const label = coveredBy
          ? t("plan.includedPill", { team: coveredBy.name })
          : info.standing === "trial"
            ? `${PLANS[planOf(terms)].name} · ${t("plan.onTrial")}`
            : PLANS[planOf(terms)].name;
        const tone: "late" | "due" | "neutral" = info.standing === "locked" || info.standing === "trial_ended" || info.standing === "expired" ? "late" : info.standing === "grace" ? "due" : "neutral";
        return [w.id, { label: info.standing === "locked" ? `${label} · ${t("plan.lockedShort")}` : label, tone }] as const;
      }),
    ),
  );
  const fromPrice = formatMoney(PLANS.team.price.month * PLANS.team.minSeats, "DZD");

  return (
    <div className="space-y-10">
      {sp.deleted === "1" && (
        <Banner role="status" tone="good">
          {t("lifecycle.deletedNotice", { days: 30 })}
        </Banner>
      )}

      <ul className="sheet divide-y divide-line overflow-hidden">
        {mine.map((w) => (
          <li key={w.id} className="flex items-center gap-3 px-4 py-3">
            <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: w.color }} />
            <span className="min-w-0 flex-1 truncate font-medium">{w.kind === "personal" ? t("workspaces.personal") : w.name}</span>
            <Pill dot={false} tone={plans[w.id].tone}>{plans[w.id].label}</Pill>
            <Pill dot={false}>{t(`team.roles.${w.role}`)}</Pill>
            {w.id === workspace.id ? (
              <Pill tone="good">{t("team.workspaces.current")}</Pill>
            ) : (
              <ActionForm action={switchWorkspace}>
                <input type="hidden" name="workspaceId" value={w.id} />
                <SubmitButton className="btn btn-ghost">{t("team.workspaces.switch")}</SubmitButton>
              </ActionForm>
            )}
          </li>
        ))}
      </ul>

      <FieldGroup title={t("lifecycle.create.sectionTitle")} description={t("lifecycle.create.sectionHint", { price: fromPrice, n: PLANS.team.minSeats })}>
        <CreateTeamButton autoOpen={sp.create === "1"} />
      </FieldGroup>

      {workspace.kind === "team" && manager && (
        <FieldGroup title={t("team.workspaces.editTitle")}>
          <ActionForm action={updateWorkspace} className="space-y-4">
            <div>
              <label htmlFor="ws-name" className="label">
                {t("team.workspaces.name")}
              </label>
              <input id="ws-name" name="name" required maxLength={60} defaultValue={workspace.name} className="input" />
            </div>
            <ColorPicker current={workspace.color} />
            <SubmitButton className="btn">{t("team.workspaces.save")}</SubmitButton>
          </ActionForm>
        </FieldGroup>
      )}

      {deleted.length > 0 && (
        <FieldGroup title={t("lifecycle.deletedTitle")} description={t("lifecycle.deletedHint", { days: 30 })}>
          <ul className="sheet divide-y divide-line overflow-hidden">
            {deleted.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span aria-hidden className="size-3 shrink-0 rounded-full opacity-50" style={{ background: w.color }} />
                <span className="min-w-0 flex-1 truncate text-muted line-through">{w.name}</span>
                <Pill tone={w.daysLeft <= 7 ? "late" : "neutral"}>{t("lifecycle.daysLeft", { n: w.daysLeft })}</Pill>
                <form action={restoreDeletedWorkspace}>
                  <input type="hidden" name="workspaceId" value={w.id} />
                  <button type="submit" className="btn btn-sm">
                    <RotateCcw size={14} aria-hidden /> {t("lifecycle.restore")}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </FieldGroup>
      )}

      {workspace.kind === "team" && workspace.role === "owner" && (
        <FieldGroup title={t("lifecycle.dangerTitle")} description={t("lifecycle.dangerHint", { days: 30 })}>
          <div className="rounded-xl border border-late/30 p-4">
            <DeleteWorkspace name={workspace.name} members={members.length} />
          </div>
        </FieldGroup>
      )}
      {workspace.kind === "personal" && <p className="text-[13px] text-muted">{t("lifecycle.personalStays")}</p>}
    </div>
  );
}
