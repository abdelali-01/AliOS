import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { activeOffers, describeOffer } from "@/lib/offers";
import { listPromoCodes } from "@/lib/promo";
import { createPromoAction, setPromoCommissionAction, setPromoDisabledAction } from "@/app/actions/admin";
import { CommissionPctButton } from "../pct-button";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill } from "@/components/ui/pill";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AdminActionButton } from "../action-button";
import { AdminPage, day } from "../parts";
import { t } from "@/lib/i18n";

// Promo codes (P7.9): each gives an offer; one may belong to any account (a
// creator, a partner) who earns a commission on payments from workspaces that used it. Gated like every /admin page.
export default function AdminPromosPage() {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={6} />
        </Page>
      }
    >
      <Promos />
    </Suspense>
  );
}

async function Promos() {
  await requirePlatformAdmin();
  const [rows, offers] = await Promise.all([listPromoCodes(), activeOffers()]);
  // Request time: this part only renders after the admin check, per request.
  const now = new Date();
  const field = "space-y-1.5";
  return (
    <AdminPage
      title={t("admin.tabs.promos")}
      description={t("admin.promos.description")}
      action={
        offers.length === 0 ? (
          <span className="text-[13px] text-muted">{t("admin.promos.needOffer")}</span>
        ) : (
          <AdminActionButton label={t("admin.promos.add")} title={t("admin.promos.addTitle")} action={createPromoAction} submit={t("admin.promos.create")} successText={t("admin.promos.created")} reason={false}>
            <div className={field}>
              <label className="label" htmlFor="promo-code">
                {t("admin.promos.code")}
              </label>
              <input id="promo-code" name="code" required minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9\- ]{2,31}" className="input uppercase" autoComplete="off" />
              <p className="text-[12.5px] text-muted">{t("admin.promos.codeHint")}</p>
            </div>
            <div className={field}>
              <label className="label" htmlFor="promo-offer">
                {t("admin.promos.offer")}
              </label>
              <select id="promo-offer" name="offerId" required className="input">
                {offers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} · {describeOffer(o)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <div className={field}>
                <label className="label" htmlFor="promo-affiliate">
                  {t("admin.promos.affiliate")}
                </label>
                <input id="promo-affiliate" name="affiliateEmail" type="email" autoComplete="off" placeholder={t("admin.promos.affiliatePlaceholder")} className="input" />
              </div>
              <div className={field}>
                <label className="label" htmlFor="promo-pct">
                  {t("admin.promos.pct")}
                </label>
                <input id="promo-pct" name="commissionPct" type="number" min={0} max={100} step={1} defaultValue={0} inputMode="numeric" className="input" />
              </div>
            </div>
            <p className="text-[12.5px] text-muted">{t("admin.promos.affiliateHint")}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className={field}>
                <label className="label" htmlFor="promo-max">
                  {t("admin.promos.maxUses")}
                </label>
                <input id="promo-max" name="maxUses" type="number" min={1} step={1} inputMode="numeric" className="input" />
                <p className="text-[12.5px] text-muted">{t("admin.promos.maxUsesHint")}</p>
              </div>
              <div className={field}>
                <label className="label" htmlFor="promo-expires">
                  {t("admin.promos.expires")}
                </label>
                <input id="promo-expires" name="expiresAt" type="date" className="input" />
                <p className="text-[12.5px] text-muted">{t("admin.promos.expiresHint")}</p>
              </div>
            </div>
          </AdminActionButton>
        )
      }
    >
      <DataTable
        caption={t("admin.nav.promos")}
        columns={[
          { key: "code", label: t("admin.promos.code") },
          { key: "offer", label: t("admin.promos.offer") },
          { key: "affiliate", label: t("admin.promos.affiliate") },
          { key: "uses", label: t("admin.promos.uses"), align: "right" },
          { key: "expires", label: t("admin.promos.expires"), align: "right" },
          { key: "state", label: t("admin.promos.state"), align: "right" },
        ]}
        rows={rows.map(({ promo, offer, affiliate }) => {
          const ended = promo.expiresAt && promo.expiresAt < now;
          const usedUp = promo.maxUses !== null && promo.uses >= promo.maxUses;
          return {
            id: promo.id,
            cells: {
              code: <code className="rounded bg-tint px-1.5 py-0.5 text-[13px] font-semibold tracking-wide">{promo.code}</code>,
              offer: (
                <span className="block min-w-0">
                  <span className="block">{offer.name}</span>
                  <span className="block text-[12.5px] text-muted">{describeOffer(offer)}</span>
                </span>
              ),
              affiliate: affiliate ? (
                <span>
                  {affiliate} <span className="text-muted">· {promo.commissionPct}%</span>
                </span>
              ) : (
                <span className="text-faint">—</span>
              ),
              uses: (
                <span className="num">
                  {promo.uses} / {promo.maxUses ?? t("admin.promos.unlimited")}
                </span>
              ),
              expires: <span className="num text-muted">{promo.expiresAt ? day(promo.expiresAt) : t("admin.promos.never")}</span>,
              state: (
                <span className="inline-flex flex-wrap items-center justify-end gap-2">
                  {promo.affiliateId && !promo.selfServe && (
                    <CommissionPctButton name={promo.code} value={promo.commissionPct} max={100} action={setPromoCommissionAction} fields={{ promoId: promo.id }} />
                  )}
                  {promo.disabledAt ? (
                    <Pill tone="faint">{t("admin.promos.disabledPill")}</Pill>
                  ) : promo.pausedAt ? (
                    <Pill tone="faint">{t("admin.promos.pausedPill")}</Pill>
                  ) : ended ? (
                    <Pill tone="faint">{t("admin.promos.expiredPill")}</Pill>
                  ) : usedUp ? (
                    <Pill tone="due">{t("admin.promos.usedUpPill")}</Pill>
                  ) : (
                    <Pill tone="good">{t("admin.promos.active")}</Pill>
                  )}
                  {promo.disabledAt ? (
                    <AdminActionButton
                      label={t("admin.promos.enable")}
                      title={t("admin.promos.enableTitle", { code: promo.code })}
                      action={setPromoDisabledAction}
                      fields={{ promoId: promo.id, disabled: "0" }}
                      submit={t("admin.promos.enable")}
                      successText={t("admin.promos.enabled")}
                      reason={false}
                    />
                  ) : (
                    <AdminActionButton
                      label={t("admin.promos.disable")}
                      title={t("admin.promos.disableTitle", { code: promo.code })}
                      description={t("admin.promos.disableHint")}
                      action={setPromoDisabledAction}
                      fields={{ promoId: promo.id, disabled: "1" }}
                      submit={t("admin.promos.disable")}
                      successText={t("admin.promos.disabled")}
                      reason={false}
                      danger
                    />
                  )}
                </span>
              ),
            },
          };
        })}
        empty={<EmptyState compact title={t("admin.promos.empty")} />}
      />
    </AdminPage>
  );
}
