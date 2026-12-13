import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { listAdmins } from "@/lib/platform-admin";
import { setAdminRoleAction } from "@/app/actions/admin";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill } from "@/components/ui/pill";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AdminActionButton } from "../action-button";
import { AdminPage, day } from "../parts";
import { t } from "@/lib/i18n";

// Who runs the console (P7.7). Every admin sees the list; only owners grant,
// change or revoke a role. Gated like every /admin page.
export default function AdminAdminsPage() {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={4} />
        </Page>
      }
    >
      <Admins />
    </Suspense>
  );
}

async function Admins() {
  const { user, adminRole } = await requirePlatformAdmin();
  const owner = adminRole === "owner";
  const rows = await listAdmins();
  return (
    <AdminPage
      title={t("admin.tabs.admins")}
      description={owner ? t("admin.admins.descriptionOwner") : t("admin.admins.description")}
      action={
        owner && (
          <AdminActionButton
            label={t("admin.admins.add")}
            title={t("admin.admins.addTitle")}
            description={t("admin.admins.addHint")}
            action={setAdminRoleAction}
            submit={t("admin.admins.addSubmit")}
            successText={t("admin.admins.added")}
          >
            <div className="space-y-1.5">
              <label className="label" htmlFor="admin-email">
                {t("admin.admins.email")}
              </label>
              <input id="admin-email" name="email" type="email" required className="input" autoComplete="off" />
            </div>
            <fieldset className="space-y-1.5">
              <legend className="label">{t("admin.admins.role")}</legend>
              <label className="flex items-center gap-2 text-[14px]">
                <input type="radio" name="role" value="admin" defaultChecked /> {t("admin.admins.roles.admin")} <span className="text-muted">· {t("admin.admins.roleHints.admin")}</span>
              </label>
              <label className="flex items-center gap-2 text-[14px]">
                <input type="radio" name="role" value="owner" /> {t("admin.admins.roles.owner")} <span className="text-muted">· {t("admin.admins.roleHints.owner")}</span>
              </label>
            </fieldset>
          </AdminActionButton>
        )
      }
    >
      <DataTable
        caption={t("admin.nav.admins")}
        columns={[
          { key: "email", label: t("admin.users.email") },
          { key: "name", label: t("admin.users.name") },
          { key: "role", label: t("admin.admins.role") },
          { key: "joined", label: t("admin.users.joined"), align: "right" },
          ...(owner ? [{ key: "actions", label: t("admin.admins.change"), align: "right" as const }] : []),
        ]}
        rows={rows.map((r) => {
          const role = r.role === "owner" ? "owner" : "admin";
          const other = role === "owner" ? "admin" : "owner";
          const self = r.id === user.id;
          return {
            id: r.id,
            cells: {
              email: (
                <a href={`/admin/users/${r.id}`} className="link">
                  {r.email}
                </a>
              ),
              name: r.name,
              role: (
                <span className="inline-flex items-center gap-2">
                  <Pill tone={role === "owner" ? "good" : "neutral"}>{t(`admin.admins.roles.${role}`)}</Pill>
                  {self && <span className="text-[12.5px] text-muted">{t("admin.admins.you")}</span>}
                </span>
              ),
              joined: <span className="num text-muted">{day(r.createdAt)}</span>,
              actions:
                owner && !self ? (
                  <span className="inline-flex flex-wrap justify-end gap-2">
                    <AdminActionButton
                      label={t(`admin.admins.makeLabel.${other}`)}
                      title={t(`admin.admins.makeTitle.${other}`, { email: r.email })}
                      action={setAdminRoleAction}
                      fields={{ userId: r.id, role: other }}
                      submit={t(`admin.admins.makeLabel.${other}`)}
                      successText={t("admin.admins.changed")}
                    />
                    <AdminActionButton
                      label={t("admin.admins.revoke")}
                      title={t("admin.admins.revokeTitle", { email: r.email })}
                      description={t("admin.admins.revokeHint")}
                      action={setAdminRoleAction}
                      fields={{ userId: r.id, role: "" }}
                      submit={t("admin.admins.revoke")}
                      successText={t("admin.admins.revoked")}
                      danger
                    />
                  </span>
                ) : undefined,
            },
          };
        })}
        empty={<EmptyState compact title={t("admin.admins.empty")} />}
      />
    </AdminPage>
  );
}
