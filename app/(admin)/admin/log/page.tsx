import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { auditActionKinds, listAudit } from "@/lib/admin-audit";
import { Pager } from "@/components/ui/data-table";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AuditTable } from "../audit-table";
import { AdminPage, FilterBar, hrefWith, param } from "../parts";
import { t } from "@/lib/i18n";

// Every admin action (P7.4), filtered by kind and by who, 100 at a time. Gated like every /admin page.
export default function AdminLogPage({ searchParams }: PageProps<"/admin/log">) {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={5} />
        </Page>
      }
    >
      <Log searchParams={searchParams} />
    </Suspense>
  );
}

const PAGE = 100;

async function Log({ searchParams }: Pick<PageProps<"/admin/log">, "searchParams">) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const q = param(sp.q) ?? "";
  const action = param(sp.action) || undefined;
  const beforeRaw = param(sp.before);
  const before = beforeRaw && !Number.isNaN(Date.parse(beforeRaw)) ? new Date(beforeRaw) : undefined;
  const [rows, kinds] = await Promise.all([listAudit({ limit: PAGE + 1, action, actor: q || undefined, before }), auditActionKinds()]);
  const more = rows.length > PAGE;
  const shown = rows.slice(0, PAGE);
  const params = { q: q || undefined, action };
  return (
    <AdminPage title={t("admin.tabs.log")} description={t("admin.log.description")}>
      <FilterBar q={q} placeholder={t("admin.log.searchActor")}>
        <label>
          <span className="sr-only">{t("admin.log.action")}</span>
          <select name="action" defaultValue={action ?? ""} className={`input w-auto ${action ? "border-primary/50 bg-tint" : ""}`}>
            <option value="">{t("admin.log.allActions")}</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
      </FilterBar>
      <AuditTable
        rows={shown}
        footer={
          before || more ? (
            <Pager
              prevLabel={t("admin.newest")}
              nextLabel={t("admin.older")}
              prevHref={before ? hrefWith("/admin/log", params, { before: null }) : undefined}
              nextHref={more ? hrefWith("/admin/log", params, { before: shown[shown.length - 1].createdAt.toISOString() }) : undefined}
            />
          ) : undefined
        }
      />
    </AdminPage>
  );
}
