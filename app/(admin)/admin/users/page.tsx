import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { listUsersPage, PAGE_SIZE, USER_FILTERS, USER_SORTS, type UserFilter, type UserSort } from "@/lib/admin-insights";
import { formatMinutes, ONLINE_MINUTES } from "@/lib/activity-time";
import { Segmented } from "@/components/ui/segmented";
import { timeAgo } from "@/lib/dates";
import { DataTable, Pager } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill } from "@/components/ui/pill";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AdminPage, FilterBar, day, hrefWith, param } from "../parts";
import { t } from "@/lib/i18n";

// Gated like every /admin page: nothing renders before the admin check.
export default function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={6} />
        </Page>
      }
    >
      <Users searchParams={searchParams} />
    </Suspense>
  );
}

async function Users({ searchParams }: Pick<PageProps<"/admin/users">, "searchParams">) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const q = param(sp.q) ?? "";
  const sort = (USER_SORTS as readonly string[]).includes(param(sp.sort) ?? "") ? (param(sp.sort) as UserSort) : "joined";
  const dir = param(sp.dir) === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(param(sp.page)) || 1);
  const show = (USER_FILTERS as readonly string[]).includes(param(sp.show) ?? "") ? (param(sp.show) as UserFilter) : "all";
  // Request time: this part only renders after the admin check, per request.
  const now = new Date();
  const { rows, total } = await listUsersPage({ q, sort, dir, page, show, now });
  const params = { q: q || undefined, sort: sort === "joined" ? undefined : sort, dir: dir === "desc" ? undefined : dir, show: show === "all" ? undefined : show };
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <AdminPage title={t("admin.tabs.people")} description={t(total === 1 ? "admin.users.descriptionOne" : "admin.users.description", { n: total })}>
      <Segmented
        label={t("admin.users.filter")}
        className="mb-4"
        items={USER_FILTERS.map((f) => ({ href: hrefWith("/admin/users", params, { show: f === "all" ? null : f, page: null }), label: t(`admin.users.show.${f}`), current: show === f }))}
      />
      <FilterBar q={q} placeholder={t("admin.searchUsers")} keep={{ sort: params.sort, dir: params.dir, show: params.show }} />
      <DataTable
        caption={t("admin.nav.users")}
        sort={{ key: sort, dir }}
        sortHref={(key, d) => hrefWith("/admin/users", params, { sort: key === "joined" ? null : key, dir: d === "desc" ? null : d, page: null })}
        columns={[
          { key: "email", label: t("admin.users.email"), sort: "email" },
          { key: "joined", label: t("admin.users.joined"), sort: "joined" },
          { key: "online", label: t("admin.usage.lastOnline"), sort: "online" },
          { key: "active", label: t("admin.usage.active7"), sort: "active", align: "right" },
          { key: "focus", label: t("admin.usage.focus7"), sort: "focus", align: "right" },
          { key: "signIn", label: t("admin.users.signIn") },
          { key: "trial", label: t("admin.users.trial") },
          { key: "workspaces", label: t("admin.users.workspaces"), align: "right" },
        ]}
        rows={rows.map((u) => ({
          id: u.id,
          href: `/admin/users/${u.id}`,
          cells: {
            email: (
              <span className="block min-w-0">
                <span className="inline-flex items-center gap-2">
                  {u.email} {u.adminRole && <Pill tone="good">{t(`admin.admins.roles.${u.adminRole}`)}</Pill>}
                  {u.blockedAt && <Pill tone="late">{t("admin.block.pill")}</Pill>}
                </span>
                <span className="block truncate text-[12.5px] text-muted">{u.name}</span>
              </span>
            ),
            joined: <span className="num text-muted">{day(u.createdAt)}</span>,
            online:
              u.lastOnline && now.getTime() - u.lastOnline.getTime() < ONLINE_MINUTES * 60_000 ? (
                <Pill tone="good">{t("admin.usage.onlineNow")}</Pill>
              ) : u.lastOnline ? (
                <span className="text-muted">{timeAgo(u.lastOnline, now)}</span>
              ) : (
                <span className="text-faint">{t("admin.usage.never")}</span>
              ),
            active: <span className="num">{u.active7 ? formatMinutes(u.active7) : <span className="text-faint">—</span>}</span>,
            focus: <span className="num">{u.focus7 ? formatMinutes(u.focus7) : <span className="text-faint">—</span>}</span>,
            signIn: (
              <span className="flex flex-wrap gap-1">
                {!u.emailVerifiedAt && <Pill tone="due">{t("admin.users.notVerified")}</Pill>}
                {u.totpEnabled && <Pill dot={false}>{t("admin.users.twoFactor")}</Pill>}
                {u.passkeys > 0 && <Pill dot={false}>{t("admin.users.passkeys", { n: u.passkeys })}</Pill>}
              </span>
            ),
            trial: u.trialEndsAt ? (
              <span className={`num ${u.trialEndsAt < now ? "text-late" : ""}`}>{day(u.trialEndsAt)}</span>
            ) : (
              <span className="text-faint">{t("admin.users.noTrial")}</span>
            ),
            workspaces: u.workspaces,
          },
        }))}
        empty={<EmptyState compact title={q ? t("admin.none") : t("admin.users.empty")} />}
        footer={
          pages > 1 ? (
            <Pager
              summary={t("admin.pageOf", { page, pages })}
              prevLabel={t("admin.prev")}
              nextLabel={t("admin.next")}
              prevHref={page > 1 ? hrefWith("/admin/users", params, { page: page > 2 ? String(page - 1) : null }) : undefined}
              nextHref={page < pages ? hrefWith("/admin/users", params, { page: String(page + 1) }) : undefined}
            />
          ) : undefined
        }
      />
    </AdminPage>
  );
}
