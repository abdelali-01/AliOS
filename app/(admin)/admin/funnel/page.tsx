import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { FUNNEL_STAGES, accountFacts, funnelBySource, funnelByWeek, limitPressure, type FunnelCounts } from "@/lib/admin-growth";
import { percent } from "@/lib/admin-insights";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { KpiStrip, type Kpi } from "@/components/ui/kpi";
import { Section } from "@/components/ui/section";
import { Segmented } from "@/components/ui/segmented";
import { Page } from "@/components/ui/page";
import { StatSkeleton, TableSkeleton } from "@/components/ui/skeletons";
import { AdminPage, day, hrefWith, param, sourceName } from "../parts";
import { Insights } from "./insights";
import { t } from "@/lib/i18n";

// Growth › Insights: usage and the KPIs beyond the overview's four (insights.tsx),
// then the sign-up funnel (launch C1) and limit pressure (C2): counts only, from
// lib/admin-growth.ts. Gated like every /admin page.
export default function AdminFunnelPage({ searchParams }: PageProps<"/admin/funnel">) {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton rows={6} columns={8} />
          <div className="mt-10">
            <StatSkeleton count={5} />
          </div>
        </Page>
      }
    >
      <Funnel searchParams={searchParams} />
    </Suspense>
  );
}

const RANGES = ["30", "90", "all"] as const;
type Range = (typeof RANGES)[number];
const DAY = 86_400_000;

/** One stage's cell: the count, and its share of sign-ups under it. */
function Cell({ counts, stage }: { counts: FunnelCounts; stage: (typeof FUNNEL_STAGES)[number] }) {
  const share = stage === "signups" ? null : percent(counts[stage], counts.signups);
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span className="num">{counts[stage]}</span>
      {share !== null && <span className="num text-[12px] text-faint">{share}%</span>}
    </span>
  );
}

const stageColumns = FUNNEL_STAGES.map((s) => ({ key: s, label: t(`admin.funnel.stages.${s}`), align: "right" as const }));
const stageCells = (counts: FunnelCounts) => Object.fromEntries(FUNNEL_STAGES.map((s) => [s, <Cell key={s} counts={counts} stage={s} />]));

async function Funnel({ searchParams }: Pick<PageProps<"/admin/funnel">, "searchParams">) {
  await requirePlatformAdmin();
  const asked = param((await searchParams).range);
  const range: Range = (RANGES as readonly string[]).includes(asked ?? "") ? (asked as Range) : "90";
  // Request time: this part only renders after the admin check, per request.
  const now = new Date();
  const since = range === "all" ? null : new Date(now.getTime() - Number(range) * DAY);
  const [facts, recent, pressure] = await Promise.all([accountFacts(since), accountFacts(new Date(now.getTime() - 8 * 7 * DAY)), limitPressure(now)]);
  const { total, rows } = funnelBySource(facts);
  const weeks = funnelByWeek(recent, now);

  const limits: Kpi[] = [
    { label: t("admin.funnel.limitKpi"), value: pressure.pct === null ? "—" : `${pressure.pct}%`, sub: t("admin.funnel.limitKpiSub", { hit: pressure.hit, trials: pressure.trials }), definition: t("admin.funnel.limitKpiDef") },
    ...(["upgraded", "paidSolo", "stillTrial", "left"] as const).map((o, i) => ({
      label: t(`admin.funnel.outcomes.${o}`),
      value: pressure.outcomes[o],
      tone: o === "left" && pressure.outcomes.left > 0 ? ("due" as const) : undefined,
      definition: i === 0 ? t("admin.funnel.outcomeDef") : undefined,
    })),
  ];

  return (
    <AdminPage title={t("admin.tabs.insights")} description={t("admin.insights.description")} width="full">
      <Suspense fallback={<StatSkeleton count={4} />}>
        <Insights now={now} />
      </Suspense>
      <Segmented
        label={t("admin.funnel.range")}
        className="mt-12 mb-4"
        items={RANGES.map((r) => ({ href: hrefWith("/admin/funnel", {}, { range: r === "90" ? null : r }), label: t(`admin.funnel.ranges.${r}`), current: r === range }))}
      />
      <Section id="by-source" title={t("admin.funnel.bySource")} description={t("admin.funnel.bySourceHint")}>
        <DataTable
          caption={t("admin.funnel.bySource")}
          columns={[{ key: "source", label: t("admin.funnel.source") }, ...stageColumns]}
          rows={
            total.signups === 0
              ? []
              : [
                  { id: "total", cells: { source: <span className="font-semibold">{t("admin.funnel.total")}</span>, ...stageCells(total) } },
                  ...rows.map((r) => ({ id: r.source, cells: { source: sourceName(r.source), ...stageCells(r.counts) } })),
                ]
          }
          empty={<EmptyState compact title={t("admin.funnel.empty")} />}
        />
        <details className="mt-3 text-[13px] text-muted">
          <summary className="cursor-pointer select-none">{t("admin.funnel.definitions")}</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>{t("admin.funnel.defs.source")}</li>
            <li>{t("admin.funnel.defs.activated")}</li>
            <li>{t("admin.funnel.defs.paid")}</li>
          </ul>
        </details>
      </Section>

      <Section id="by-week" className="mt-10" title={t("admin.funnel.byWeek")} description={t("admin.funnel.byWeekHint")}>
        <DataTable
          caption={t("admin.funnel.byWeek")}
          columns={[{ key: "week", label: t("admin.funnel.week") }, ...stageColumns]}
          rows={weeks
            .slice()
            .reverse()
            .map((w) => ({ id: w.week.toISOString(), cells: { week: <span className="num">{day(w.week)}</span>, ...stageCells(w.counts) } }))}
          empty={<EmptyState compact title={t("admin.funnel.empty")} />}
        />
      </Section>

      <Section id="limits" className="mt-10" title={t("admin.funnel.limits")} description={t("admin.funnel.limitsHint")}>
        <KpiStrip kpis={limits} definitionsLabel={t("admin.kpi.definitions")} />
      </Section>
    </AdminPage>
  );
}
