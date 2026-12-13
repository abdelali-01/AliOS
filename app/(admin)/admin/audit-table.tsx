import type { schema } from "@/lib/db";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDateTime } from "@/lib/dates";
import { t } from "@/lib/i18n";

type Row = typeof schema.adminAudit.$inferSelect;

const targetHref = (r: Row) => (r.targetType === "workspace" && r.targetId ? `/admin/workspaces/${r.targetId}` : r.targetType === "user" && r.targetId ? `/admin/users/${r.targetId}` : undefined);

/** Admin log entries (P7.4), newest first. Rendered only inside gated admin pages. */
export function AuditTable({ rows, footer }: { rows: Row[]; footer?: React.ReactNode }) {
  return (
    <DataTable
      caption={t("admin.nav.log")}
      columns={[
        { key: "when", label: t("admin.log.when"), className: "whitespace-nowrap" },
        { key: "who", label: t("admin.log.who") },
        { key: "action", label: t("admin.log.action") },
        { key: "target", label: t("admin.log.target") },
        { key: "reason", label: t("admin.log.reason") },
      ]}
      rows={rows.map((r) => {
        const name = typeof r.detail?.email === "string" ? r.detail.email : typeof r.detail?.name === "string" ? r.detail.name : r.targetId?.slice(0, 8);
        const href = targetHref(r);
        return {
          id: r.id,
          cells: {
            when: <span className="num text-muted">{formatDateTime(r.createdAt)}</span>,
            who: r.actorEmail,
            action: <code className="rounded bg-tint px-1.5 py-0.5 text-[12.5px]">{r.action}</code>,
            target: href ? (
              <a href={href} className="link">
                {name}
              </a>
            ) : (
              <span className="text-muted">{[r.targetType, name].filter(Boolean).join(" ")}</span>
            ),
            reason: r.reason ?? undefined,
          },
        };
      })}
      empty={<EmptyState compact title={t("admin.log.empty")} />}
      footer={footer}
    />
  );
}
