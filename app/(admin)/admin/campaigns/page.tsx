import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { activeOffers, describeOffer, listOffers } from "@/lib/offers";
import { campaignStats } from "@/lib/admin-growth";
import { link } from "@/lib/auth-emails";
import { formatMoney } from "@/lib/format";
import { createCampaignAction, disableCampaignAction, setCampaignCommissionAction } from "@/app/actions/admin";
import { CommissionPctButton } from "../pct-button";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill, type Tone } from "@/components/ui/pill";
import { CopyButton } from "@/components/ui/copy-button";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AdminActionButton } from "../action-button";
import { AdminPage, day } from "../parts";
import { t } from "@/lib/i18n";

// Campaign links (launch C3): /r/<slug> for DMs, creators and events, with
// what each brought, from sign-up to commission. Gated like every /admin page.
export default function AdminCampaignsPage() {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={7} />
        </Page>
      }
    >
      <Campaigns />
    </Suspense>
  );
}

type LinkState = "live" | "off" | "full" | "ended";
const TONE: Record<LinkState, Tone> = { live: "good", off: "faint", full: "neutral", ended: "faint" };
const dzd = (n: number) => formatMoney(n, "DZD");

async function Campaigns() {
  await requirePlatformAdmin();
  const [rows, offers, all] = await Promise.all([campaignStats(), activeOffers(), listOffers()]);
  // Request time: this part only renders after the admin check, per request.
  const now = new Date();
  const offerName = new Map(all.map((o) => [o.id, `${o.name} · ${describeOffer(o)}`]));
  const field = "space-y-1.5";
  return (
    <AdminPage
      title={t("admin.tabs.links")}
      description={t("admin.campaigns.description")}
      action={
        <AdminActionButton label={t("admin.campaigns.add")} title={t("admin.campaigns.addTitle")} description={t("admin.campaigns.addHint")} action={createCampaignAction} submit={t("admin.campaigns.create")} successText={t("admin.campaigns.created")} reason={false}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className={field}>
              <label className="label" htmlFor="camp-slug">
                {t("admin.campaigns.slug")}
              </label>
              <input id="camp-slug" name="slug" required maxLength={40} pattern="[a-z0-9]([a-z0-9\-]{0,38}[a-z0-9])?" className="input lowercase" autoComplete="off" placeholder="dm" />
              <p className="text-[12.5px] text-muted">{t("admin.campaigns.slugHint")}</p>
            </div>
            <div className={field}>
              <label className="label" htmlFor="camp-label">
                {t("admin.campaigns.label")}
              </label>
              <input id="camp-label" name="label" required minLength={2} maxLength={60} className="input" autoComplete="off" />
              <p className="text-[12.5px] text-muted">{t("admin.campaigns.labelHint", { example: "Instagram DM" })}</p>
            </div>
          </div>
          <div className={field}>
            <label className="label" htmlFor="camp-offer">
              {t("admin.campaigns.offer")}
            </label>
            <select id="camp-offer" name="offerId" className="input" defaultValue="">
              <option value="">{t("admin.campaigns.noOffer")}</option>
              {offers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} · {describeOffer(o)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className={field}>
              <label className="label" htmlFor="camp-affiliate">
                {t("admin.campaigns.affiliate")}
              </label>
              <input id="camp-affiliate" name="affiliateEmail" type="email" className="input" autoComplete="off" />
              <p className="text-[12.5px] text-muted">{t("admin.campaigns.affiliateHint")}</p>
            </div>
            <div className={field}>
              <label className="label" htmlFor="camp-pct">
                {t("admin.campaigns.commission")}
              </label>
              <input id="camp-pct" name="commissionPct" type="number" min={0} max={50} step={1} defaultValue={0} inputMode="numeric" className="input" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className={field}>
              <label className="label" htmlFor="camp-max">
                {t("admin.campaigns.maxUses")}
              </label>
              <input id="camp-max" name="maxUses" type="number" min={1} step={1} inputMode="numeric" className="input" />
              <p className="text-[12.5px] text-muted">{t("admin.campaigns.maxUsesHint")}</p>
            </div>
            <div className={field}>
              <label className="label" htmlFor="camp-ends">
                {t("admin.campaigns.expires")}
              </label>
              <input id="camp-ends" name="expiresOn" type="date" className="input" />
              <p className="text-[12.5px] text-muted">{t("admin.campaigns.expiresHint")}</p>
            </div>
          </div>
        </AdminActionButton>
      }
    >
      <DataTable
        caption={t("admin.nav.campaigns")}
        columns={[
          { key: "link", label: t("admin.campaigns.link") },
          { key: "offer", label: t("admin.campaigns.offerCol") },
          { key: "signups", label: t("admin.campaigns.signups"), align: "right" },
          { key: "activated", label: t("admin.campaigns.activated"), align: "right" },
          { key: "paid", label: t("admin.campaigns.paid"), align: "right" },
          { key: "revenue", label: t("admin.campaigns.revenue"), align: "right" },
          { key: "due", label: t("admin.campaigns.due"), align: "right" },
        ]}
        rows={rows.map(({ link: l, signups, activated, paid, revenue, commissionDue }) => {
          const state: LinkState = l.disabledAt ? "off" : l.expiresAt && l.expiresAt <= now ? "ended" : l.maxUses != null && l.uses >= l.maxUses ? "full" : "live";
          const url = link(`/r/${l.slug}`);
          return {
            id: l.id,
            cells: {
              link: (
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{t("admin.campaigns.path", { slug: l.slug })}</span>
                    <Pill tone={TONE[state]}>{t(`admin.campaigns.state.${state}`)}</Pill>
                  </div>
                  <p className="text-[12.5px] text-muted">
                    {l.label}
                    {l.maxUses != null && <> · {t("admin.campaigns.uses", { n: l.uses, max: l.maxUses })}</>}
                    {l.expiresAt && <> · {day(l.expiresAt)}</>}
                    {l.commissionPct > 0 && <> · {l.commissionPct}%</>}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {state === "live" && <CopyButton value={url} label={t("admin.campaigns.copy")} />}
                    {l.affiliateUserId && !l.disabledAt && (
                      <CommissionPctButton name={t("admin.campaigns.path", { slug: l.slug })} value={l.commissionPct} max={50} action={setCampaignCommissionAction} fields={{ linkId: l.id }} />
                    )}
                    {!l.disabledAt && (
                      <AdminActionButton
                        label={t("admin.campaigns.disable")}
                        title={t("admin.campaigns.disableTitle", { slug: l.slug })}
                        description={t("admin.campaigns.disableHint")}
                        action={disableCampaignAction}
                        fields={{ linkId: l.id }}
                        submit={t("admin.campaigns.disable")}
                        successText={t("admin.campaigns.disabled")}
                        reason={false}
                        danger
                      />
                    )}
                  </div>
                </div>
              ),
              offer: <span className="text-muted">{l.offerId ? (offerName.get(l.offerId) ?? "") : t("admin.campaigns.noOffer")}</span>,
              signups: <span className="num">{signups}</span>,
              activated: <span className="num">{activated}</span>,
              paid: <span className="num">{paid}</span>,
              revenue: <span className="num">{dzd(revenue)}</span>,
              due: <span className="num">{dzd(commissionDue)}</span>,
            },
          };
        })}
        empty={<EmptyState compact title={t("admin.campaigns.empty")}>{t("admin.campaigns.emptyHint")}</EmptyState>}
      />
    </AdminPage>
  );
}
