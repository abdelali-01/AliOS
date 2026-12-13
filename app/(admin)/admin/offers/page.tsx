import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { SYSTEM_OFFERS, describeOffer, listOffers } from "@/lib/offers";
import { archiveOfferAction, createOfferAction, setFounderAction } from "@/app/actions/admin";
import { founderStats } from "@/lib/admin-growth";
import { formatMoney } from "@/lib/format";
import { KpiStrip, type Kpi } from "@/components/ui/kpi";
import { Section } from "@/components/ui/section";
import { OFFER_KINDS } from "@/lib/db/schema";
import { PLAN_IDS, PLANS } from "@/lib/plans";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill } from "@/components/ui/pill";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AdminActionButton } from "../action-button";
import { AdminPage, day } from "../parts";
import { t } from "@/lib/i18n";

// The offers catalogue (P7.9): what a promo code, an invite, a referral or an
// admin can give a workspace. Gated like every /admin page.
export default function AdminOffersPage() {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={5} />
        </Page>
      }
    >
      <Offers />
    </Suspense>
  );
}

/** The new-offer fields; every kind's hint shows, so nothing hides behind a choice. */
function OfferFields() {
  return (
    <>
      <div className="space-y-1.5">
        <label className="label" htmlFor="offer-name">
          {t("admin.offers.name")}
        </label>
        <input id="offer-name" name="name" required minLength={2} maxLength={80} className="input" placeholder={t("admin.offers.namePlaceholder")} />
      </div>
      <fieldset className="space-y-1.5">
        <legend className="label">{t("admin.offers.kind")}</legend>
        {OFFER_KINDS.map((k, i) => (
          <label key={k} className="flex items-start gap-2 text-[14px]">
            <input type="radio" name="kind" value={k} defaultChecked={i === 0} className="mt-1" />
            <span>
              {t(`admin.offers.kinds.${k}`)}
              <span className="block text-[12.5px] text-muted">{t(`admin.offers.kindHints.${k}`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label className="label" htmlFor="offer-value">
            {t("admin.offers.value")}
          </label>
          <input id="offer-value" name="value" type="number" required min={0} step={1} inputMode="numeric" className="input" />
        </div>
        <div className="space-y-1.5">
          <label className="label" htmlFor="offer-plan">
            {t("admin.offers.plan")}
          </label>
          <select id="offer-plan" name="plan" className="input" defaultValue="">
            <option value="">—</option>
            {PLAN_IDS.map((p) => (
              <option key={p} value={p}>
                {PLANS[p].name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="label" htmlFor="offer-months">
            {t("admin.offers.months")}
          </label>
          <input id="offer-months" name="months" type="number" min={1} max={36} step={1} inputMode="numeric" className="input" />
        </div>
      </div>
      <p className="text-[12.5px] text-muted">
        {t("admin.offers.valueHint")} {t("admin.offers.planHint")} {t("admin.offers.monthsHint")}
      </p>
    </>
  );
}

/** The window's last day in Algiers (UTC+1), for the date field. */
const algiersDay = (d: Date) => new Date(d.getTime() + 3_600_000).toISOString().slice(0, 10);

async function Offers() {
  await requirePlatformAdmin();
  // Request time: this part only renders after the admin check, per request.
  const now = new Date();
  const [all, f] = await Promise.all([listOffers(), founderStats(now)]);
  // The waitlist and founder offers are the service's own records for the buddy (launch B3), not offers to give.
  const system = new Set<string>(Object.values(SYSTEM_OFFERS));
  const rows = all.filter((o) => !system.has(o.id));
  const founderKpis: Kpi[] = [
    { label: t("admin.founder.founders"), value: f.founders, sub: t("admin.founder.foundersSub", { n: f.paying }), definition: t("admin.founder.foundersDef"), href: "/admin/subscriptions?show=paid" },
    { label: t("admin.founder.mrr"), value: formatMoney(f.mrr, "DZD"), definition: t("admin.founder.mrrDef") },
    f.open
      ? { label: t("admin.founder.daysLeft"), value: f.daysLeft, sub: t("admin.founder.daysLeftSub", { date: day(f.window.endsAt) }), tone: f.daysLeft <= 3 ? "due" : undefined, definition: t("admin.founder.daysLeftDef") }
      : { label: t("admin.founder.daysLeft"), value: t("admin.founder.closed"), sub: t("admin.founder.closedSub", { date: day(f.window.endsAt) }), definition: t("admin.founder.daysLeftDef") },
  ];
  return (
    <AdminPage
      title={t("admin.tabs.offers")}
      description={t("admin.offers.description")}
      action={
        <AdminActionButton label={t("admin.offers.add")} title={t("admin.offers.addTitle")} action={createOfferAction} submit={t("admin.offers.create")} successText={t("admin.offers.created")} reason={false}>
          <OfferFields />
        </AdminActionButton>
      }
    >
      <Section
        id="founder"
        className="mb-10"
        title={t("admin.founder.title")}
        description={t("admin.founder.description")}
        action={
          <AdminActionButton label={t("admin.founder.edit")} title={t("admin.founder.editTitle")} description={t("admin.founder.editHint")} action={setFounderAction} submit={t("admin.founder.save")} successText={t("admin.founder.saved")} reason={false}>
            <div className="space-y-1.5">
              <label className="label" htmlFor="founder-ends">
                {t("admin.founder.endsOn")}
              </label>
              <input id="founder-ends" name="endsOn" type="date" required defaultValue={algiersDay(f.window.endsAt)} className="input w-48" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="label" htmlFor="founder-solo">
                  {t("admin.founder.solo")}
                </label>
                <input id="founder-solo" name="solo" type="number" required min={1} max={PLANS.solo.price.month - 1} step={1} defaultValue={f.window.prices.solo} inputMode="numeric" className="input" />
              </div>
              <div className="space-y-1.5">
                <label className="label" htmlFor="founder-pro">
                  {t("admin.founder.pro")}
                </label>
                <input id="founder-pro" name="pro" type="number" required min={1} max={PLANS.pro.price.month - 1} step={1} defaultValue={f.window.prices.pro} inputMode="numeric" className="input" />
              </div>
            </div>
          </AdminActionButton>
        }
      >
        <KpiStrip kpis={founderKpis} definitionsLabel={t("admin.kpi.definitions")} />
      </Section>
      <DataTable
        caption={t("admin.nav.offers")}
        columns={[
          { key: "name", label: t("admin.offers.name") },
          { key: "gives", label: t("admin.offers.gives") },
          { key: "used", label: t("admin.offers.used"), align: "right" },
          { key: "created", label: t("admin.offers.createdOn"), align: "right" },
          { key: "state", label: t("admin.offers.state"), align: "right" },
        ]}
        rows={rows.map((o) => ({
          id: o.id,
          cells: {
            name: <span className="font-medium">{o.name}</span>,
            gives: describeOffer(o),
            used: <span className="num">{o.used}</span>,
            created: <span className="num text-muted">{day(o.createdAt)}</span>,
            state: o.archivedAt ? (
              <Pill tone="faint">{t("admin.offers.archivedPill")}</Pill>
            ) : (
              <span className="inline-flex items-center gap-2">
                <Pill tone="good">{t("admin.offers.active")}</Pill>
                <AdminActionButton
                  label={t("admin.offers.archive")}
                  title={t("admin.offers.archiveTitle", { name: o.name })}
                  description={t("admin.offers.archiveHint")}
                  action={archiveOfferAction}
                  fields={{ offerId: o.id }}
                  submit={t("admin.offers.archive")}
                  successText={t("admin.offers.archived")}
                  reason={false}
                  danger
                />
              </span>
            ),
          },
        }))}
        empty={<EmptyState compact title={t("admin.offers.empty")} />}
      />
    </AdminPage>
  );
}
