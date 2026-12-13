import { Suspense } from "react";
import { redirect } from "next/navigation";
import { selfHosted } from "@/lib/edition";
import { requireWorkspace } from "@/lib/auth";
import { paymentsOf } from "@/lib/payments";
import { isPlanId, PLANS } from "@/lib/plans";
import { formatMoney } from "@/lib/format";
import { formatFullDay } from "@/lib/dates";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { SettingsHeader } from "@/components/ui/field-group";
import { TableSkeleton } from "@/components/ui/skeletons";
import { t } from "@/lib/i18n";

export const metadata = { title: t("plan.history.metaTitle") };

// Plan & billing → Billing history (2026-12-06): every payment you made for
// your plan, newest first. Yours alone: plans belong to the person who pays.
export default function BillingHistoryPage() {
  return (
    <>
      <SettingsHeader title={t("plan.history.title")} description={t("plan.history.description")} />
      <Suspense fallback={<TableSkeleton columns={4} />}>
        <History />
      </Suspense>
    </>
  );
}

const day = (d: Date) => formatFullDay(d.toISOString().slice(0, 10));

async function History() {
  const { scope } = await requireWorkspace();
  // Self-hosted servers sell nothing: no plan, referral or commission pages (lib/edition.ts).
  if (selfHosted()) redirect("/settings");
  const rows = await paymentsOf(scope.userId);
  return (
    <DataTable
      caption={t("plan.history.title")}
      columns={[
        { key: "date", label: t("plan.history.date") },
        { key: "plan", label: t("plan.history.plan") },
        { key: "how", label: t("plan.history.how") },
        { key: "amount", label: t("plan.history.amount"), align: "right" },
      ]}
      rows={rows.map((p) => ({
        id: p.id,
        cells: {
          date: <span className="num">{day(p.paidAt)}</span>,
          plan: (
            <span>
              {isPlanId(p.plan) ? PLANS[p.plan].name : p.plan}
              <span className="text-muted"> · {t(p.period === "year" ? "plan.history.yearly" : "plan.history.monthly")}</span>
              {p.seats > 1 && <span className="text-muted"> · {t("plan.history.seats", { n: p.seats })}</span>}
            </span>
          ),
          how: <span className="text-muted">{t(p.provider === "slickpay" ? "plan.history.card" : "plan.history.manual")}</span>,
          amount: <span className="num font-medium">{formatMoney(p.amount, "DZD")}</span>,
        },
      }))}
      empty={<EmptyState compact title={t("plan.history.empty")}>{t("plan.history.emptyHint")}</EmptyState>}
    />
  );
}
