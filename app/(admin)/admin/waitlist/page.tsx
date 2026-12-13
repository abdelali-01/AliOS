import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { listWaitlist } from "@/lib/admin-insights";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill } from "@/components/ui/pill";
import { Segmented } from "@/components/ui/segmented";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AdminPage, FilterBar, OfferField, day, hrefWith, param } from "../parts";
import { activeOffers, describeOffer } from "@/lib/offers";
import { INVITE_DAYS } from "@/lib/platform-invites";
import { importWaitlistAction, inviteWaitlistAction, sendInvitesAction } from "@/app/actions/admin";
import { AdminActionButton } from "../action-button";
import { CsvField } from "./csv-field";
import { t } from "@/lib/i18n";

// The mystore waitlist (P5.3) and who of it has an account yet. Gated like every /admin page.
export default function AdminWaitlistPage({ searchParams }: PageProps<"/admin/waitlist">) {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={4} />
        </Page>
      }
    >
      <Waitlist searchParams={searchParams} />
    </Suspense>
  );
}

async function Waitlist({ searchParams }: Pick<PageProps<"/admin/waitlist">, "searchParams">) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const offers = (await activeOffers()).map((o) => ({ id: o.id, name: o.name, label: describeOffer(o) }));
  const q = param(sp.q) ?? "";
  const joined = param(sp.joined) === "yes" ? "yes" : param(sp.joined) === "no" ? "no" : undefined;
  const { rows, total, joined: joinedCount } = await listWaitlist({ q, joined });
  const params = { q: q || undefined };
  return (
    <AdminPage
      title={t("admin.tabs.waitlist")}
      description={t("admin.waitlist.description")}
      action={
        <div className="flex flex-wrap justify-end gap-2">
          <AdminActionButton label={t("admin.waitlistImport.import")} title={t("admin.waitlistImport.title")} action={importWaitlistAction} submit={t("admin.waitlistImport.submit")} successText={t("admin.waitlistImport.done")} reason={false}>
            <CsvField />
            <div className="space-y-1.5">
              <label className="label" htmlFor="waitlist-source">
                {t("admin.waitlistImport.source")}
              </label>
              <input id="waitlist-source" name="source" required defaultValue="mystore" pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,39}" className="input" />
              <p className="text-[12.5px] text-muted">{t("admin.waitlistImport.sourceHint")}</p>
            </div>
          </AdminActionButton>
          <AdminActionButton
            label={t("admin.waitlistImport.inviteSelected")}
            title={t("admin.waitlistImport.inviteSelectedTitle")}
            description={t("admin.waitlistImport.inviteSelectedHint")}
            action={sendInvitesAction}
            submit={t("admin.invites.submit")}
            reason={false}
            formId="waitlist-invite"
          >
            <OfferField id="waitlist-invite-offer" offers={offers} />
          </AdminActionButton>
          <AdminActionButton
            label={t("admin.waitlistImport.inviteNotYet")}
            title={t("admin.waitlistImport.inviteNotYetTitle")}
            description={t("admin.waitlistImport.inviteNotYetHint", { n: total - joinedCount, days: INVITE_DAYS })}
            action={inviteWaitlistAction}
            submit={t("admin.invites.submit")}
            reason={false}
          >
            <OfferField id="waitlist-all-offer" offers={offers} />
          </AdminActionButton>
        </div>
      }
    >
      <Segmented
        label={t("admin.waitlist.filter")}
        className="mb-4"
        items={[
          { href: hrefWith("/admin/waitlist", params, { joined: null }), label: t("admin.waitlist.all"), current: !joined, count: total },
          { href: hrefWith("/admin/waitlist", params, { joined: "yes" }), label: t("admin.waitlist.joined"), current: joined === "yes", count: joinedCount },
          { href: hrefWith("/admin/waitlist", params, { joined: "no" }), label: t("admin.waitlist.notYet"), current: joined === "no", count: total - joinedCount },
        ]}
      />
      <FilterBar q={q} placeholder={t("admin.waitlist.search")} keep={{ joined }} />
      <DataTable
        caption={t("admin.nav.waitlist")}
        columns={[
          { key: "email", label: t("admin.users.email") },
          { key: "source", label: t("admin.waitlist.source") },
          { key: "added", label: t("admin.waitlist.added") },
          { key: "account", label: t("admin.waitlist.account") },
        ]}
        rows={rows.map((r) => ({
          id: r.email,
          href: r.userId ? `/admin/users/${r.userId}` : undefined,
          cells: {
            email: r.joinedAt ? (
              r.email
            ) : (
              <label className="inline-flex items-center gap-2">
                {/* Joins the "Invite selected" form by its id. */}
                <input type="checkbox" name="pick" value={r.email} form="waitlist-invite" aria-label={t("admin.waitlistImport.select", { email: r.email })} className="size-4" />
                {r.email}
              </label>
            ),
            source: <span className="text-muted">{r.source}</span>,
            added: <span className="num text-muted">{day(r.addedAt)}</span>,
            account: r.joinedAt ? <Pill tone="good">{t("admin.waitlist.joinedOn", { date: day(r.joinedAt) })}</Pill> : <Pill tone="neutral">{t("admin.waitlist.notYet")}</Pill>,
          },
        }))}
        empty={<EmptyState compact title={q || joined ? t("admin.none") : t("admin.waitlist.empty")} />}
      />
    </AdminPage>
  );
}
