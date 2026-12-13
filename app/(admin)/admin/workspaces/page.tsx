import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { listWorkspaces, standingOf } from "@/lib/admin-data";
import { PLANS, isPlanId } from "@/lib/plans";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AdminPage, FilterBar, StandingPill, day, param } from "../parts";
import { t } from "@/lib/i18n";

// Gated like every /admin page: nothing renders before the admin check.
export default function AdminWorkspacesPage({ searchParams }: PageProps<"/admin/workspaces">) {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={6} />
        </Page>
      }
    >
      <Workspaces searchParams={searchParams} />
    </Suspense>
  );
}

async function Workspaces({ searchParams }: Pick<PageProps<"/admin/workspaces">, "searchParams">) {
  await requirePlatformAdmin();
  const q = param((await searchParams).q) ?? "";
  const rows = await listWorkspaces({ q });
  // Request time: this part only renders after the admin check, per request.
  const now = new Date();
  return (
    <AdminPage title={t("admin.tabs.teams")} description={t("admin.workspaces.description")}>
      <FilterBar q={q} placeholder={t("admin.searchWorkspaces")} />
      <DataTable
        caption={t("admin.nav.workspaces")}
        columns={[
          { key: "name", label: t("admin.workspaces.name") },
          { key: "owner", label: t("admin.workspaces.owner") },
          { key: "members", label: t("admin.workspaces.members"), align: "right" },
          { key: "plan", label: t("admin.workspaces.plan") },
          { key: "standing", label: t("admin.workspaces.standing") },
          { key: "until", label: t("admin.workspaces.until") },
          { key: "created", label: t("admin.workspaces.created") },
        ]}
        rows={rows.map((w) => {
          const standing = w.status ? standingOf({ status: w.status, trialEndsAt: w.trialEndsAt, currentPeriodEnd: w.currentPeriodEnd }, now) : null;
          const until = standing === "trial" || standing === "trial_ended" ? w.trialEndsAt : w.currentPeriodEnd;
          return {
            id: w.id,
            href: `/admin/workspaces/${w.id}`,
            cells: {
              // A personal workspace is just "Personal": the owner column says whose.
              name:
                w.kind === "team" ? (
                  <span>
                    {w.name} <span className="font-normal text-muted">· {t("admin.workspaces.team")}</span>
                  </span>
                ) : (
                  t("admin.workspaces.personal")
                ),
              owner: <span className="text-muted">{w.owner}</span>,
              members: w.members,
              plan: w.plan ? `${isPlanId(w.plan) ? PLANS[w.plan].name : w.plan}${w.plan === "team" ? ` · ${t("admin.workspaces.seats", { n: w.seats ?? 0 })}` : ""}` : undefined,
              standing: <StandingPill standing={standing} />,
              until: until ? <span className={`num ${until < now ? "text-late" : ""}`}>{day(until)}</span> : undefined,
              created: <span className="num text-muted">{day(w.createdAt)}</span>,
            },
          };
        })}
        empty={<EmptyState compact title={q ? t("admin.none") : t("admin.workspaces.empty")} />}
        footer={rows.length >= 200 ? <span>{t("admin.capped", { n: 200 })}</span> : undefined}
      />
    </AdminPage>
  );
}
