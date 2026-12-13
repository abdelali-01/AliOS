import { Suspense } from "react";
import { redirect } from "next/navigation";
import { selfHosted } from "@/lib/edition";
import { requireAuth } from "@/lib/auth";
import { myReferrals, referralCodeFor, referralSettings } from "@/lib/referrals";
import { link } from "@/lib/auth-emails";
import { formatLongDate } from "@/lib/dates";
import type { ReferralStatus } from "@/lib/db/schema";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill, type Tone } from "@/components/ui/pill";
import { CopyButton } from "@/components/ui/copy-button";
import { FigureStrip } from "@/components/ui/figure";
import { SettingsHeader } from "@/components/ui/field-group";
import { FormSkeleton } from "@/components/ui/skeletons";
import { t } from "@/lib/i18n";

export const metadata = { title: t("referrals.metaTitle") };

// Invite friends (P7.11; months since 2026-12-06): your own referral link, what
// a friend gets, each friend who joined, and the free months you earned. Yours,
// not the workspace's.
export default function ReferralsSettingsPage() {
  return (
    <>
      <SettingsHeader title={t("referrals.title")} description={t("referrals.description")} />
      <Suspense fallback={<FormSkeleton />}>
        <Referrals />
      </Suspense>
    </>
  );
}

const TONE: Record<ReferralStatus, Tone> = { pending: "neutral", rewarded: "good", flagged: "due", void: "faint" };

async function Referrals() {
  const { user } = await requireAuth();
  // Self-hosted servers sell nothing: no plan, referral or commission pages (lib/edition.ts).
  if (selfHosted()) redirect("/settings");
  const [code, mine, rules] = await Promise.all([referralCodeFor(user.id), myReferrals(user.id), referralSettings()]);
  const url = link(`/r/${code}`);
  const earns = rules.monthlyRewardMonths > 0 || rules.yearlyRewardMonths > 0;
  return (
    <div className="space-y-8">
      <section aria-labelledby="ref-link" className="sheet space-y-3 p-5">
        <h2 id="ref-link" className="font-medium">
          {t("referrals.linkTitle")}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg bg-tint px-3 py-2 text-[13.5px]">{url}</code>
          <CopyButton value={url} label={t("referrals.copy")} />
        </div>
        <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-muted">
          <li>{rules.referredBonusDays > 0 ? t("referrals.friendGets", { days: rules.referredBonusDays }) : t("referrals.friendGetsNothing")}</li>
          {earns && <li>{t("referrals.youGet", { monthly: rules.monthlyRewardMonths, yearly: rules.yearlyRewardMonths })}</li>}
        </ul>
      </section>
      <FigureStrip
        figures={[
          { label: t("referrals.joined"), value: mine.joined },
          { label: t("referrals.pending"), value: mine.pending },
          { label: t("referrals.rewarded"), value: mine.rewarded },
          { label: t("referrals.monthsEarned"), value: mine.monthsEarned },
        ]}
      />
      <section aria-labelledby="ref-friends" className="space-y-3">
        <h2 id="ref-friends" className="font-medium">
          {t("referrals.friendsTitle")}
        </h2>
        {mine.friends.length === 0 ? (
          <EmptyState compact title={t("referrals.noFriends")} />
        ) : (
          <ul className="sheet divide-y divide-line">
            {mine.friends.map((f, i) => (
              <li key={i} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{f.firstName}</span>
                  <span className="block text-[12.5px] text-muted">{t("referrals.joinedOn", { date: formatLongDate(f.joinedAt) })}</span>
                </span>
                <Pill tone={TONE[f.status]}>{f.status === "rewarded" ? t("referrals.states.rewarded", { n: f.months ?? 0 }) : t(`referrals.states.${f.status}`)}</Pill>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
