import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { revenueByMonth } from "@/lib/admin-data";
import { adminKpis, fillMonths, monthLabel } from "@/lib/admin-insights";
import { formatMoney } from "@/lib/format";
import { BarChart } from "@/components/ui/bar-chart";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { KpiStrip } from "@/components/ui/kpi";
import { Section } from "@/components/ui/section";
import { Page } from "@/components/ui/page";
import { StatSkeleton, TableSkeleton } from "@/components/ui/skeletons";
import { AdminPage } from "../parts";
import { t } from "@/lib/i18n";

// Money received, from the payments ledger (P7.2), next to what the plans are
// worth now. Gated like every /admin page.
export default function AdminRevenuePage() {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <StatSkeleton count={3} />
          <div className="mt-10">
            <TableSkeleton columns={3} />
          </div>
        </Page>
      }
    >
      <Revenue />
    </Suspense>
  );
}

const dzd = (n: number) => formatMoney(n, "DZD");

async function Revenue() {
  await requirePlatformAdmin();
  // Request time: this part only renders after the admin check, per request.
  const now = new Date();
  const [rows, k] = await Promise.all([revenueByMonth(), adminKpis(now)]);
  const months = fillMonths(rows, now);
  const year = months.reduce((a, m) => a + m.total, 0);
  const thisMonth = months[months.length - 1];
  return (
    <AdminPage title={t("admin.tabs.revenue")} description={t("admin.overview.revenueHint")}>
      <KpiStrip
        kpis={[
          { label: t("admin.revenue.thisMonth"), value: dzd(thisMonth.total), sub: t("admin.revenue.payments", { n: thisMonth.payments }), definition: t("admin.revenue.receivedDef") },
          { label: t("admin.revenue.year"), value: dzd(year), trend: months.map((m) => m.total), definition: t("admin.revenue.receivedDef") },
          { label: t("admin.kpi.mrr"), value: dzd(k.mrr), sub: t("admin.kpi.mrrSub", { n: k.paying }), definition: t("admin.kpi.mrrDef") },
        ]}
        definitionsLabel={t("admin.kpi.definitions")}
      />
      <Section id="chart" className="mt-10" title={t("admin.charts.revenue")}>
        <BarChart data={months.map((m) => ({ label: monthLabel(m.month), value: m.total }))} label={t("admin.charts.revenue")} format={dzd} height={180} />
      </Section>
      <Section id="months" className="mt-10" title={t("admin.revenue.byMonth")}>
        <DataTable
          caption={t("admin.revenue.byMonth")}
          columns={[
            { key: "month", label: t("admin.overview.month") },
            { key: "payments", label: t("admin.overview.payments"), align: "right" },
            { key: "total", label: t("admin.overview.total"), align: "right" },
          ]}
          rows={rows.map((r) => ({ id: r.month, cells: { month: <span className="num">{r.month}</span>, payments: r.payments, total: <span className="font-medium">{dzd(r.total)}</span> } }))}
          empty={<EmptyState compact title={t("admin.overview.noRevenue")} />}
        />
      </Section>
    </AdminPage>
  );
}
