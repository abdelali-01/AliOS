import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { listSubscriptions, SUB_FILTERS, type SubFilter } from "@/lib/admin-insights";
import { PLANS, isPlanId } from "@/lib/plans";
import { formatMoney } from "@/lib/format";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Segmented } from "@/components/ui/segmented";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AdminPage, StandingPill, day, hrefWith, param } from "../parts";
import { t } from "@/lib/i18n";

// Every subscription by where it stands (P7.5). Gated like every /admin page.
export default function AdminSubscriptionsPage({ searchParams }: PageProps<"/admin/subscriptions">) {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={6} />
        </Page>
      }
    >
      <Subscriptions searchParams={searchParams} />
    </Suspense>
  );
}

async function Subscriptions({ searchParams }: Pick<PageProps<"/admin/subscriptions">, "searchParams">) {
  await requirePlatformAdmin();
  const shown = param((await searchParams).show);
  const filter: SubFilter = (SUB_FILTERS as readonly string[]).includes(shown ?? "") ? (shown as SubFilter) : "all";
  // Request time: this part only renders after the admin check, per request.
  const now = new Date();
  const { rows, counts } = await listSubscriptions(filter, now);
  const total = rows.reduce((a, r) => a + r.monthly, 0);
  return (
    <AdminPage title={t("admin.tabs.subscriptions")} description={t("admin.subscriptions.description")}>
      <Segmented
        label={t("admin.subscriptions.filter")}
        className="mb-4"
        items={SUB_FILTERS.map((f) => ({
          href: hrefWith("/admin/subscriptions", {}, { show: f === "all" ? null : f }),
          label: f === "all" ? t("admin.subscriptions.all") : t(`admin.standing.${f}`),
          current: f === filter,
          count: counts[f],
        }))}
      />
      <DataTable
        caption={t("admin.nav.subscriptions")}
        columns={[
          { key: "name", label: t("admin.subscriptions.subscriber") },
          { key: "team", label: t("admin.subscriptions.team") },
          { key: "plan", label: t("admin.workspaces.plan") },
          { key: "standing", label: t("admin.workspaces.standing") },
          { key: "until", label: t("admin.workspaces.until") },
          { key: "monthly", label: t("admin.subscriptions.monthly"), align: "right" },
        ]}
        rows={rows.map((r) => {
          const until = r.standing === "trial" || r.standing === "trial_ended" ? r.trialEndsAt : r.currentPeriodEnd;
          return {
            id: r.userId,
            href: `/admin/users/${r.userId}#subscription`,
            cells: {
              name: (
                <span className="block min-w-0">
                  <span className="block truncate">{r.name || r.email}</span>
                  <span className="block truncate text-[12.5px] text-muted">{r.email}</span>
                </span>
              ),
              team: r.team ? r.team : <span className="text-faint">—</span>,
              plan: [isPlanId(r.plan) ? PLANS[r.plan].name : r.plan, t(r.period === "year" ? "admin.periods.year" : "admin.periods.month"), r.plan === "team" ? t("admin.workspaces.seats", { n: r.seats }) : null]
                .filter(Boolean)
                .join(" · "),
              standing: <StandingPill standing={r.standing} />,
              until: until ? <span className={`num ${until < now ? "text-late" : ""}`}>{day(until)}</span> : undefined,
              monthly: r.monthly ? formatMoney(r.monthly, "DZD") : undefined,
            },
          };
        })}
        empty={<EmptyState compact title={t("admin.subscriptions.empty")} />}
        footer={total > 0 ? <span>{t("admin.subscriptions.total", { amount: formatMoney(total, "DZD") })}</span> : undefined}
      />
    </AdminPage>
  );
}
