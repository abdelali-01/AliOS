import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { ADMIN_CHECKOUT_FILTERS, listCheckouts, manualPaymentSettings, manualReady, type AdminCheckoutFilter } from "@/lib/checkout";
import { setManualPaymentAction, testSlickpayAction } from "@/app/actions/checkout";
import { slickpaySetupProblems } from "@/lib/slickpay";
import { billingMode } from "@/lib/billing";
import { PLANS, isPlanId } from "@/lib/plans";
import { formatMoney } from "@/lib/format";
import { formatDateTime } from "@/lib/dates";
import type { CheckoutStatus } from "@/lib/db/schema";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Segmented } from "@/components/ui/segmented";
import { Banner } from "@/components/ui/banner";
import { Pill, type Tone } from "@/components/ui/pill";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AdminActionButton } from "../action-button";
import { CheckoutDecision } from "../checkout-decision";
import { AdminPage, hrefWith, param } from "../parts";
import { t } from "@/lib/i18n";

// Payments people started (P5.4): receipts to check first, then everything by
// status. Approving applies the plan; rejecting sends the reason to the payer,
// who can upload again. Gated like every /admin page; each change is logged.
export default function AdminPaymentsPage({ searchParams }: PageProps<"/admin/payments">) {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={6} />
        </Page>
      }
    >
      <Payments searchParams={searchParams} />
    </Suspense>
  );
}

const TONE: Record<CheckoutStatus, Tone> = { pending: "neutral", submitted: "due", paid: "good", rejected: "late", failed: "late", expired: "neutral", cancelled: "neutral" };

async function Payments({ searchParams }: Pick<PageProps<"/admin/payments">, "searchParams">) {
  await requirePlatformAdmin();
  const shown = param((await searchParams).show);
  const filter: AdminCheckoutFilter = (ADMIN_CHECKOUT_FILTERS as readonly string[]).includes(shown ?? "") ? (shown as AdminCheckoutFilter) : "submitted";
  const [rows, settings] = await Promise.all([listCheckouts(filter), manualPaymentSettings()]);
  const mode = billingMode();
  // What would stop card payment, told apart (2026-12-07): it used to always blame a missing key.
  const cardProblems = slickpaySetupProblems();
  const manual = manualReady(settings);
  return (
    <AdminPage
      title={t("admin.tabs.payments")}
      description={t("checkout.admin.description")}
      action={
        <span className="flex flex-wrap gap-2">
          <AdminActionButton label={t("checkout.admin.slickpay.test")} title={t("checkout.admin.slickpay.testTitle")} description={t("checkout.admin.slickpay.testHint")} action={testSlickpayAction} submit={t("checkout.admin.slickpay.run")} reason={false} />
          <AdminActionButton label={t("checkout.settings.open")} title={t("checkout.settings.title")} description={t("checkout.settings.hint")} action={setManualPaymentAction} submit={t("checkout.settings.save")} successText={t("checkout.settings.saved")} reason={false}>
          <SettingField name="ccp" label={t("checkout.manual.ccp")} value={settings.ccp} numeric />
          <SettingField name="ccpKey" label={t("checkout.manual.ccpKey")} value={settings.ccpKey} numeric />
          <SettingField name="rip" label={t("checkout.manual.rip")} value={settings.rip} numeric hint={t("checkout.settings.ripHint")} />
          <SettingField name="holder" label={t("checkout.manual.holder")} value={settings.holder} />
          <SettingField name="whatsapp" label={t("checkout.settings.whatsapp")} value={settings.whatsapp} numeric hint={t("checkout.settings.whatsappHint")} />
        </AdminActionButton>
        </span>
      }
    >
      {mode !== "live" && <Banner className="mb-4">{t("checkout.admin.notLive")}</Banner>}
      {mode === "live" && (cardProblems.length > 0 || !manual) && (
        <Banner tone="due" className="mb-4">
          {[cardProblems.includes("noKey") && t("checkout.admin.noCard"), cardProblems.includes("appUrl") && t("checkout.admin.appUrl"), !manual && t("checkout.admin.noManual")].filter(Boolean).join(" ")}
        </Banner>
      )}
      <Segmented
        label={t("checkout.admin.filter")}
        className="mb-4"
        items={ADMIN_CHECKOUT_FILTERS.map((f) => ({
          href: hrefWith("/admin/payments", {}, { show: f === "submitted" ? null : f }),
          label: t(`checkout.status.${f}`),
          current: f === filter,
        }))}
      />
      <DataTable
        caption={t("admin.nav.payments")}
        columns={[
          { key: "ref", label: t("checkout.admin.ref") },
          { key: "who", label: t("checkout.admin.who") },
          { key: "plan", label: t("admin.workspaces.plan") },
          { key: "amount", label: t("checkout.admin.amount"), align: "right" },
          { key: "status", label: t("checkout.admin.status") },
          { key: "actions", label: t("checkout.admin.actions"), align: "right" },
        ]}
        rows={rows.map(({ c, email, name }) => ({
          id: c.id,
          cells: {
            ref: (
              <span className="block">
                <span dir="ltr" className="num block font-medium">
                  {c.ref}
                </span>
                <span className="block text-[12.5px] text-muted">
                  {t(c.method === "slickpay" ? "checkout.admin.byCard" : "checkout.admin.byHand")} · {formatDateTime(c.submittedAt ?? c.createdAt)}
                </span>
              </span>
            ),
            who: (
              <a href={`/admin/users/${c.userId}#subscription`} className="link block min-w-0">
                <span className="block truncate">{name || email}</span>
                <span className="block truncate text-[12.5px] text-muted">{email}</span>
                {/* What they typed with the receipt: the name on the transfer and a phone. */}
                {(c.payerName || c.payerPhone) && (
                  <span className="block truncate text-[12.5px] text-muted">
                    {c.payerName}
                    {c.payerName && c.payerPhone ? " · " : ""}
                    {c.payerPhone && <span dir="ltr">{c.payerPhone}</span>}
                  </span>
                )}
              </a>
            ),
            plan: [isPlanId(c.plan) ? PLANS[c.plan].name : c.plan, t(c.period === "year" ? "admin.periods.year" : "admin.periods.month"), c.plan === "team" ? t("admin.workspaces.seats", { n: c.seats }) : null].filter(Boolean).join(" · "),
            amount: <span className="num">{formatMoney(c.amount, "DZD")}</span>,
            status: (
              <span className="block">
                <Pill tone={TONE[c.status]}>{t(`checkout.status.${c.status}`)}</Pill>
                {c.rejectReason && <span className="mt-1 block text-[12.5px] text-muted">{c.rejectReason}</span>}
              </span>
            ),
            actions: <CheckoutDecision c={c} who={name || email} />,
          },
        }))}
        empty={<EmptyState compact title={filter === "submitted" ? t("checkout.admin.emptyWaiting") : t("checkout.admin.empty")} />}
      />
    </AdminPage>
  );
}

function SettingField({ name, label, value, numeric, hint }: { name: string; label: string; value: string; numeric?: boolean; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <label className="label" htmlFor={`pay-${name}`}>
        {label}
      </label>
      <input id={`pay-${name}`} name={name} defaultValue={value} dir={numeric ? "ltr" : undefined} inputMode={numeric ? "numeric" : undefined} autoComplete="off" className="input" />
      {hint && <p className="text-[12.5px] text-muted">{hint}</p>}
    </div>
  );
}
