import { Suspense } from "react";
import { redirect } from "next/navigation";
import { selfHosted } from "@/lib/edition";
import { requireAuth } from "@/lib/auth";
import { myEarnings, type EarnerState } from "@/lib/earnings";
import { commissionAccessFor, myCreatorCodes } from "@/lib/creator-codes";
import { CreatorCodes } from "@/components/earn/creator-codes";
import { link } from "@/lib/auth-emails";
import { formatMoney } from "@/lib/format";
import { formatFullDay } from "@/lib/dates";
import { CopyButton } from "@/components/ui/copy-button";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { FigureStrip } from "@/components/ui/figure";
import { SettingsHeader } from "@/components/ui/field-group";
import { Pill, type Tone } from "@/components/ui/pill";
import { FormSkeleton } from "@/components/ui/skeletons";
import { t } from "@/lib/i18n";

export const metadata = { title: t("commissions.metaTitle") };

// Commissions (launch): the codes and links someone owns as a creator or
// partner, and their share of each payment those brought in. Yours, not the
// workspace's; nobody who paid is named. Listed in Settings once you have
// commission access, own a code or a link, or have earned (lib/earnings.ts
// isEarner). With access, "Your codes" lets you make and split your own.
export default function CommissionsSettingsPage() {
  return (
    <>
      <SettingsHeader title={t("commissions.title")} description={t("commissions.description")} />
      <Suspense fallback={<FormSkeleton />}>
        <Commissions />
      </Suspense>
    </>
  );
}

const dzd = (n: number) => formatMoney(n, "DZD");
const day = (d: Date) => formatFullDay(d.toISOString().slice(0, 10));
const STATE_TONE: Record<EarnerState, Tone> = { live: "good", off: "neutral", ended: "neutral", usedUp: "neutral" };
const STATE_LABEL: Record<EarnerState, string> = { live: t("commissions.state.live"), off: t("commissions.state.off"), ended: t("commissions.state.ended"), usedUp: t("commissions.state.usedUp") };

async function Commissions() {
  const { user } = await requireAuth();
  // Self-hosted servers sell nothing: no plan, referral or commission pages (lib/edition.ts).
  if (selfHosted()) redirect("/settings");
  const [mine, access, own] = await Promise.all([myEarnings(user.id), commissionAccessFor(user.id), myCreatorCodes(user.id)]);
  const sources = [
    ...mine.codes.map((c) => ({ id: c.id, kind: "code" as const, name: c.code, copy: c.code, detail: c.offerName, pct: c.pct, uses: c.uses, state: c.state })),
    ...mine.links.map((l) => ({ id: l.id, kind: "link" as const, name: t("commissions.linkPath", { slug: l.slug }), copy: link(`/r/${l.slug}`), detail: l.label, pct: l.pct, uses: l.uses, state: l.state })),
  ];
  return (
    <div className="space-y-8">
      <FigureStrip
        figures={[
          { label: t("commissions.due"), value: dzd(mine.due) },
          { label: t("commissions.paid"), value: dzd(mine.paid) },
          { label: t("commissions.count"), value: mine.commissions.length },
        ]}
      />

      {(access || own.length > 0) && (
        <section aria-labelledby="earn-codes" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="earn-codes" className="font-medium">
              {t("commissions.codes.title")}
            </h2>
            <span className="num text-[13px] text-muted">{t("commissions.codes.count", { n: own.length })}</span>
          </div>
          {access ? (
            <>
              <p className="text-[13.5px] text-muted">{t("commissions.codes.description", { total: access.totalPct })}</p>
              <CreatorCodes total={access.totalPct} codes={own.map((c) => ({ id: c.id, code: c.code, discountPct: c.discountPct, commissionPct: c.commissionPct, uses: c.uses, paused: c.paused, locked: c.locked }))} />
            </>
          ) : (
            <>
              {/* Access taken away: their codes stay listed, paused, so they know where they stand. */}
              <p className="text-[13.5px] text-muted">{t("commissions.codes.noAccess")}</p>
              <ul className="sheet divide-y divide-line overflow-hidden">
                {own.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
                    <code className="rounded bg-tint px-1.5 py-0.5 text-[13px] font-semibold tracking-wide">{c.code}</code>
                    <Pill tone="faint">{t("commissions.codes.paused")}</Pill>
                    <span className="num text-[13px] text-muted">{t("commissions.codes.uses", { n: c.uses })}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {sources.length > 0 || !access ? (
      <section aria-labelledby="earn-sources" className="space-y-3">
        <h2 id="earn-sources" className="font-medium">
          {t("commissions.sourcesTitle")}
        </h2>
        {sources.length === 0 ? (
          <EmptyState compact title={t("commissions.noSources")} />
        ) : (
          <ul className="sheet divide-y divide-line overflow-hidden">
            {sources.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <code className="rounded bg-tint px-1.5 py-0.5 text-[13px]">{s.name}</code>
                    <Pill tone={STATE_TONE[s.state]}>{STATE_LABEL[s.state]}</Pill>
                  </p>
                  <p className="mt-1 text-[13px] text-muted">
                    {t(s.kind === "code" ? "commissions.codeLine" : "commissions.linkLine", { detail: s.detail, pct: s.pct, uses: s.uses })}
                  </p>
                </div>
                {s.state === "live" && <CopyButton value={s.copy} label={t(s.kind === "code" ? "commissions.copyCode" : "commissions.copyLink")} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      ) : null}

      <section aria-labelledby="earn-list" className="space-y-3">
        <h2 id="earn-list" className="font-medium">
          {t("commissions.listTitle")}
        </h2>
        <DataTable
          caption={t("commissions.listTitle")}
          columns={[
            { key: "when", label: t("commissions.when") },
            { key: "source", label: t("commissions.source") },
            { key: "amount", label: t("commissions.amount"), align: "right" },
            { key: "state", label: t("commissions.stateLabel"), align: "right" },
          ]}
          rows={mine.commissions.map((r) => ({
            id: r.id,
            cells: {
              when: <span className="num">{day(r.at)}</span>,
              source: <code className="rounded bg-tint px-1.5 py-0.5 text-[12.5px]">{r.code ?? t("commissions.linkPath", { slug: r.slug ?? "" })}</code>,
              amount: <span className="num font-medium">{t("commissions.amountLine", { amount: dzd(r.amount), pct: r.pct })}</span>,
              state: r.paidOutAt ? <Pill tone="good">{t("commissions.paidPill")}</Pill> : <Pill tone="due">{t("commissions.duePill")}</Pill>,
            },
          }))}
          empty={<EmptyState compact title={t("commissions.empty")} />}
        />
        <p className="text-[13px] text-muted">{t("commissions.payoutHint")}</p>
      </section>
    </div>
  );
}
