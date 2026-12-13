import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { listCommissions } from "@/lib/payments";
import { listCommissionAccess } from "@/lib/creator-codes";
import { grantCommissionAccessAction, markCommissionPaidAction, revokeCommissionAccessAction, setCommissionTotalAction } from "@/app/actions/admin";
import { Section } from "@/components/ui/section";
import { formatMoney } from "@/lib/format";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill } from "@/components/ui/pill";
import { Segmented } from "@/components/ui/segmented";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AdminActionButton } from "../action-button";
import { AdminPage, day, param } from "../parts";
import { t } from "@/lib/i18n";

// What creators and partners earned from their promo codes and campaign links
// (P7.9, launch), paid out by hand. Any account can earn; each sees its own in
// Settings → Commissions. Above the ledger: who has commission access (their
// own codes, 2026-12-06), given and changed here.
// Gated like every /admin page.
export default function AdminCommissionsPage({ searchParams }: PageProps<"/admin/commissions">) {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={6} />
        </Page>
      }
    >
      <Commissions searchParams={searchParams} />
    </Suspense>
  );
}

const dzd = (n: number) => formatMoney(n, "DZD");

async function Commissions({ searchParams }: Pick<PageProps<"/admin/commissions">, "searchParams">) {
  await requirePlatformAdmin();
  const all = param((await searchParams).show) === "all";
  const [rows, people] = await Promise.all([listCommissions({ unpaid: !all }), listCommissionAccess()]);
  const due = rows.filter((r) => !r.c.paidOutAt).reduce((n, r) => n + r.c.amount, 0);
  return (
    <AdminPage title={t("admin.tabs.partners")} description={t("admin.commissions.description")}>
      <Section
        id="access"
        className="mb-10"
        title={t("admin.commissions.access.title")}
        description={t("admin.commissions.access.description")}
        action={
          <AdminActionButton
            label={t("admin.commissions.access.give")}
            title={t("admin.commissions.access.giveTitle")}
            action={grantCommissionAccessAction}
            submit={t("admin.commissions.access.give")}
            successText={t("admin.commissions.access.given")}
            reason={false}
          >
            <div className="space-y-1.5">
              <label className="label" htmlFor="access-email">
                {t("admin.commissions.access.email")}
              </label>
              <input id="access-email" name="email" type="email" required autoComplete="off" className="input" />
            </div>
            <TotalField id="access-total" defaultValue={30} />
          </AdminActionButton>
        }
      >
        <DataTable
          caption={t("admin.commissions.access.title")}
          columns={[
            { key: "person", label: t("admin.commissions.access.person") },
            { key: "total", label: t("admin.commissions.access.total"), align: "right" },
            { key: "codes", label: t("admin.commissions.access.codes") },
            { key: "actions", label: t("admin.commissions.state"), align: "right" },
          ]}
          rows={people.map((p) => ({
            id: p.userId,
            cells: {
              person: (
                <a href={`/admin/users/${p.userId}`} className="link block min-w-0">
                  <span className="block">{p.name}</span>
                  <span className="block text-[12.5px] text-muted">{p.email}</span>
                </a>
              ),
              total: <span className="num font-medium">{p.totalPct}%</span>,
              codes: p.codes.length ? (
                <ul className="space-y-1">
                  {p.codes.map((c) => (
                    <li key={c.code} className="flex flex-wrap items-center gap-2 text-[13px]">
                      <code className="rounded bg-tint px-1.5 py-0.5 text-[12.5px] font-semibold tracking-wide">{c.code}</code>
                      <span className="num text-muted">{t("admin.commissions.access.split", { discount: c.discount, commission: c.commission })}</span>
                      <span className="num text-faint">{t("admin.commissions.access.uses", { n: c.uses })}</span>
                      {c.paused && <Pill tone="faint">{t("admin.commissions.access.pausedPill")}</Pill>}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-faint">{t("admin.commissions.access.noCodes")}</span>
              ),
              actions: p.revokedAt ? (
                <Pill tone="faint">{t("admin.commissions.access.removedPill")}</Pill>
              ) : (
                <span className="inline-flex flex-wrap items-center justify-end gap-2">
                  <AdminActionButton
                    label={t("admin.commissions.access.change")}
                    title={t("admin.commissions.access.changeTitle", { email: p.email })}
                    description={
                      <>
                        {t("admin.commissions.access.changeHint")}
                        {p.codes.length > 0 && (
                          <span className="mt-1 block">
                            {t("admin.commissions.access.changeCodes", { codes: p.codes.map((c) => `${c.code} ${c.discount}/${c.commission}`).join(", ") })}
                          </span>
                        )}
                      </>
                    }
                    action={setCommissionTotalAction}
                    fields={{ userId: p.userId }}
                    submit={t("admin.commissions.access.change")}
                    successText={t("admin.commissions.access.changed")}
                    reason={false}
                  >
                    <TotalField id={`total-${p.userId}`} defaultValue={p.totalPct} />
                  </AdminActionButton>
                  <AdminActionButton
                    label={t("admin.commissions.access.remove")}
                    title={t("admin.commissions.access.removeTitle", { email: p.email })}
                    description={t("admin.commissions.access.removeHint")}
                    action={revokeCommissionAccessAction}
                    fields={{ userId: p.userId }}
                    submit={t("admin.commissions.access.remove")}
                    successText={t("admin.commissions.access.removed")}
                    reason={false}
                    danger
                  />
                </span>
              ),
            },
          }))}
          empty={<EmptyState compact title={t("admin.commissions.access.empty")} />}
        />
      </Section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label={t("admin.commissions.state")}
          items={[
            { href: "/admin/commissions", label: t("admin.commissions.unpaid"), current: !all },
            { href: "/admin/commissions?show=all", label: t("admin.commissions.all"), current: all },
          ]}
        />
        {due > 0 && <span className="num text-[14px] font-medium">{t("admin.commissions.total", { amount: dzd(due) })}</span>}
      </div>
      <DataTable
        caption={t("admin.nav.commissions")}
        columns={[
          { key: "affiliate", label: t("admin.commissions.affiliate") },
          { key: "code", label: t("admin.commissions.code") },
          { key: "when", label: t("admin.commissions.when") },
          { key: "payment", label: t("admin.commissions.payment"), align: "right" },
          { key: "amount", label: t("admin.commissions.amount"), align: "right" },
          { key: "state", label: t("admin.commissions.state"), align: "right" },
        ]}
        rows={rows.map((r) => ({
          id: r.c.id,
          cells: {
            affiliate: (
              <a href={`/admin/users/${r.c.affiliateId}`} className="link">
                {r.affiliate}
              </a>
            ),
            code: <code className="rounded bg-tint px-1.5 py-0.5 text-[12.5px]">{r.code ?? t("admin.commissions.linkPath", { slug: r.campaign ?? "" })}</code>,
            when: r.workspaceId ? (
              <a href={`/admin/workspaces/${r.workspaceId}`} className="link num">
                {day(r.paidAt)}
              </a>
            ) : (
              <span className="num">{day(r.paidAt)}</span>
            ),
            payment: <span className="num text-muted">{dzd(r.paymentAmount)}</span>,
            amount: (
              <span className="num font-medium">
                {dzd(r.c.amount)} <span className="text-muted">· {r.c.pct}%</span>
              </span>
            ),
            state: r.c.paidOutAt ? (
              <Pill tone="good">{t("admin.commissions.paidPill")}</Pill>
            ) : (
              <AdminActionButton
                label={t("admin.commissions.markPaid")}
                title={t("admin.commissions.markTitle", { amount: dzd(r.c.amount), email: r.affiliate })}
                description={t("admin.commissions.markHint")}
                action={markCommissionPaidAction}
                fields={{ commissionId: r.c.id }}
                submit={t("admin.commissions.markPaid")}
                successText={t("admin.commissions.marked")}
                reason={false}
              />
            ),
          },
        }))}
        empty={<EmptyState compact title={t("admin.commissions.empty")} />}
      />
    </AdminPage>
  );
}

function TotalField({ id, defaultValue }: { id: string; defaultValue: number }) {
  return (
    <div className="space-y-1.5">
      <label className="label" htmlFor={id}>
        {t("admin.commissions.access.total")}
      </label>
      <input id={id} name="totalPct" type="number" required min={1} max={100} step={1} defaultValue={defaultValue} inputMode="numeric" className="input" />
      <p className="text-[12.5px] text-muted">{t("admin.commissions.access.totalHint")}</p>
    </div>
  );
}
