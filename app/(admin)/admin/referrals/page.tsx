import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import type { ReferralStatus } from "@/lib/db/schema";
import { listReferrals, referralSettings } from "@/lib/referrals";
import { decideReferralAction, setReferralSettingsAction } from "@/app/actions/admin";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill, type Tone } from "@/components/ui/pill";
import { Banner } from "@/components/ui/banner";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AdminActionButton } from "../action-button";
import { AdminPage, day, hrefWith, param } from "../parts";
import { Segmented } from "@/components/ui/segmented";
import { t } from "@/lib/i18n";

// User referrals (P7.11; months since 2026-12-06): who brought whom, the months each earned, and the rules. Gated like every /admin page.
export default function AdminReferralsPage({ searchParams }: PageProps<"/admin/referrals">) {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={5} />
        </Page>
      }
    >
      <Referrals searchParams={searchParams} />
    </Suspense>
  );
}

const STATE_TONE: Record<ReferralStatus, Tone> = { pending: "neutral", rewarded: "good", flagged: "late", void: "faint" };

const SHOWS = ["all", "flagged", "pending", "rewarded"] as const;
type Show = (typeof SHOWS)[number];

async function Referrals({ searchParams }: Pick<PageProps<"/admin/referrals">, "searchParams">) {
  await requirePlatformAdmin();
  const asked = param((await searchParams).show);
  const show: Show = (SHOWS as readonly string[]).includes(asked ?? "") ? (asked as Show) : "all";
  const [all, rules] = await Promise.all([listReferrals(), referralSettings()]);
  const counts = Object.fromEntries(SHOWS.map((s) => [s, s === "all" ? all.length : all.filter((r) => r.r.status === s).length])) as Record<Show, number>;
  const rows = show === "all" ? all : all.filter((r) => r.r.status === show);
  const num = (id: string, name: keyof typeof rules, max: number, label: string, hint: string) => (
    <div className="space-y-1.5">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input id={id} name={name} type="number" required min={0} max={max} step={1} defaultValue={rules[name]} inputMode="numeric" className="input w-32" />
      <p className="text-[12.5px] text-muted">{hint}</p>
    </div>
  );
  return (
    <AdminPage
      title={t("admin.tabs.referrals")}
      description={t("admin.referrals.description")}
      action={
        <AdminActionButton label={t("admin.referrals.settings")} title={t("admin.referrals.settingsTitle")} description={t("admin.referrals.settingsHint")} action={setReferralSettingsAction} submit={t("admin.referrals.save")} successText={t("admin.referrals.saved")} reason={false}>
          {num("ref-bonus", "referredBonusDays", 60, t("admin.referrals.bonusDays"), t("admin.referrals.bonusDaysHint"))}
          {num("ref-monthly", "monthlyRewardMonths", 24, t("admin.referrals.monthlyMonths"), t("admin.referrals.monthlyMonthsHint"))}
          {num("ref-yearly", "yearlyRewardMonths", 24, t("admin.referrals.yearlyMonths"), t("admin.referrals.yearlyMonthsHint"))}
        </AdminActionButton>
      }
    >
      <Segmented
        label={t("admin.referrals.filter")}
        className="mb-4"
        items={SHOWS.map((f) => ({
          href: hrefWith("/admin/referrals", {}, { show: f === "all" ? null : f }),
          label: f === "all" ? t("admin.referrals.all") : t(`admin.referrals.states.${f}`),
          current: f === show,
          count: counts[f],
        }))}
      />
      <Banner className="mb-6">{t("admin.referrals.now", { days: rules.referredBonusDays, monthly: rules.monthlyRewardMonths, yearly: rules.yearlyRewardMonths })}</Banner>
      <DataTable
        caption={t("admin.nav.referrals")}
        columns={[
          { key: "referrer", label: t("admin.referrals.referrer") },
          { key: "referred", label: t("admin.referrals.referred") },
          { key: "when", label: t("admin.referrals.when"), align: "right" },
          { key: "state", label: t("admin.referrals.state"), align: "right" },
          { key: "reward", label: t("admin.referrals.reward"), align: "right" },
        ]}
        rows={rows.map(({ r, referrer, referred, referredId }) => ({
          id: r.id,
          cells: {
            referrer: (
              <a href={`/admin/users/${r.referrerId}`} className="link">
                {referrer}
              </a>
            ),
            referred: (
              <a href={`/admin/users/${referredId}`} className="link">
                {referred}
              </a>
            ),
            when: <span className="num text-muted">{day(r.createdAt)}</span>,
            state: (
              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                <Pill tone={STATE_TONE[r.status]}>{t(`admin.referrals.states.${r.status}`)}</Pill>
                {r.status === "flagged" && r.flagReason && r.flagReason in FLAGS && <span className="text-[12.5px] text-late">{t(`admin.referrals.flags.${r.flagReason as keyof typeof FLAGS}`)}</span>}
              </span>
            ),
            reward: (
              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                <span className="num">{r.rewardMonths ? t("admin.referrals.months", { n: r.rewardMonths }) : t("admin.referrals.noReward")}</span>
                {r.status === "flagged" && (
                  <>
                    <AdminActionButton label={t("admin.referrals.approve")} title={t("admin.referrals.approveTitle")} description={t("admin.referrals.approveHint")} action={decideReferralAction} fields={{ referralId: r.id, approve: "1" }} submit={t("admin.referrals.approve")} successText={t("admin.referrals.approved")} />
                    <AdminActionButton label={t("admin.referrals.decline")} title={t("admin.referrals.declineTitle")} description={t("admin.referrals.declineHint")} action={decideReferralAction} fields={{ referralId: r.id, approve: "0" }} submit={t("admin.referrals.decline")} successText={t("admin.referrals.declined")} danger />
                  </>
                )}
              </span>
            ),
          },
        }))}
        empty={<EmptyState compact title={show === "all" ? t("admin.referrals.empty") : t("admin.referrals.noneHere")} />}
      />
    </AdminPage>
  );
}

const FLAGS = { "same-email": 1, "same-device": 1, "same-payer": 1 } as const;
