import Link from "next/link";
import { Check } from "lucide-react";
import { manualDetailsOf, openCheckoutOf } from "@/lib/checkout";
import { cancelCheckoutAction } from "@/app/actions/checkout";
import { PLANS, isPlanId } from "@/lib/plans";
import { formatMoney } from "@/lib/format";
import { formatDateTime } from "@/lib/dates";
import { Banner } from "../ui/banner";
import { Section } from "../ui/section";
import { ActionForm, SubmitButton } from "../action-form";
import { ManualPayPanel, WhatsAppHelp } from "./manual-pay-panel";
import { t } from "@/lib/i18n";

/**
 * The payer's unfinished payment on Plan and billing (P5.4), so nobody loses
 * track of one: a card payment left on SATIM's page (go back, or check again), a
 * manual one waiting for its receipt (the same panel as the checkout), or a
 * receipt we're checking (what happens next, and WhatsApp for questions).
 */
export async function OpenCheckout({ payerId }: { payerId: string }) {
  const c = await openCheckoutOf(payerId);
  if (!c) return null;
  const what = t("checkout.open.what", { plan: isPlanId(c.plan) ? PLANS[c.plan].name : c.plan, period: t(c.period === "year" ? "checkout.yearly" : "checkout.monthly"), amount: formatMoney(c.amount, "DZD") });
  const cancel = (
    <ActionForm action={cancelCheckoutAction} successText={t("checkout.open.cancelled")}>
      <input type="hidden" name="ref" value={c.ref} />
      <SubmitButton className="btn btn-ghost btn-sm" pendingText={t("checkout.open.cancelling")}>
        {t("checkout.open.cancel")}
      </SubmitButton>
    </ActionForm>
  );

  if (c.method === "slickpay") {
    return (
      <Banner
        tone="due"
        title={t("checkout.open.cardTitle", { ref: c.ref })}
        action={
          <>
            {c.payUrl && (
              <a href={c.payUrl} className="btn btn-primary btn-sm">
                {t("checkout.open.cardContinue")}
              </a>
            )}
            <Link href={`/settings/plan/return?ref=${c.ref}`} className="btn btn-sm">
              {t("checkout.open.cardCheck")}
            </Link>
            {cancel}
          </>
        }
      >
        {what}
      </Banner>
    );
  }

  const details = await manualDetailsOf(c);
  if (c.status === "submitted") {
    const steps = [t("checkout.done.received"), t("checkout.done.checking"), t("checkout.done.active")];
    return (
      <Section id="payment" title={t("checkout.open.checkingTitle", { ref: c.ref })} description={`${what} · ${t("checkout.open.sentAt", { when: formatDateTime(c.submittedAt ?? c.updatedAt) })}`}>
        <div className="sheet space-y-4 p-5">
          <ol className="grid gap-2 sm:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s} aria-current={i === 1 ? "step" : undefined} className="flex items-center gap-2 text-[14px]">
                <span className={`flex size-6 shrink-0 items-center justify-center rounded-full ${i === 0 ? "bg-good text-white" : i === 1 ? "bg-primary text-white ring-4 ring-primary/20" : "bg-tint text-muted"}`}>
                  {i === 0 ? <Check size={13} strokeWidth={3} aria-hidden /> : <span className="num text-[11.5px]">{i + 1}</span>}
                </span>
                <span className={i === 2 ? "text-muted" : "font-medium"}>{s}</span>
              </li>
            ))}
          </ol>
          <p className="text-[13.5px] text-muted">{t("checkout.open.checkingBody")}</p>
          {details.whatsapp && <WhatsAppHelp href={details.whatsapp} />}
        </div>
      </Section>
    );
  }

  return (
    <Section id="payment" title={c.status === "rejected" ? t("checkout.open.rejectedTitle", { ref: c.ref }) : t("checkout.open.manualTitle", { ref: c.ref })} description={what} action={cancel}>
      <div className="sheet p-5">
        <ManualPayPanel details={details} />
      </div>
    </Section>
  );
}
