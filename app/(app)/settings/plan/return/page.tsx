import { Suspense } from "react";
import { redirect } from "next/navigation";
import { selfHosted } from "@/lib/edition";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { returnFromCard } from "@/lib/checkout";
import { subscriptionOf } from "@/lib/subscriptions";
import { PLANS, isPlanId } from "@/lib/plans";
import { formatMoney } from "@/lib/format";
import { formatFullDay } from "@/lib/dates";
import { SettingsHeader } from "@/components/ui/field-group";
import { Banner } from "@/components/ui/banner";
import { FormSkeleton } from "@/components/ui/skeletons";
import { CheckStepper } from "@/components/billing/check-again";
import { t } from "@/lib/i18n";

export const metadata = { title: t("checkout.return.metaTitle") };

// Where SATIM sends people back after a card payment (P5.4). Coming back says
// nothing by itself: the page asks SlickPay about the invoice and shows what it
// says. Still waiting, it asks again a few times on its own.
export default function CardReturnPage({ searchParams }: PageProps<"/settings/plan/return">) {
  return (
    <>
      <SettingsHeader title={t("checkout.return.title")} description={t("checkout.return.description")} />
      <Suspense fallback={<FormSkeleton fields={2} />}>
        <Result searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Result({ searchParams }: { searchParams: PageProps<"/settings/plan/return">["searchParams"] }) {
  const [{ user }, sp] = await Promise.all([requireWorkspace(), searchParams]);
  // Self-hosted servers sell nothing: no plan, referral or commission pages (lib/edition.ts).
  if (selfHosted()) redirect("/settings");
  const ref = typeof sp.ref === "string" ? sp.ref : "";
  const back = (
    <Link href="/settings/plan" className="btn btn-sm">
      {t("checkout.return.back")}
    </Link>
  );
  const found = await returnFromCard(user.id, ref);
  if (!found) return <Banner tone="late" title={t("checkout.return.unknownTitle")} action={back}>{t("checkout.return.unknownBody")}</Banner>;
  const { checkout: c, result } = found;
  const plan = isPlanId(c.plan) ? PLANS[c.plan].name : c.plan;
  const amount = formatMoney(c.amount, "DZD");

  if (c.status === "paid" || result === "paid") {
    const sub = await subscriptionOf(user.id);
    return (
      <Banner tone="good" role="status" title={t("checkout.return.paidTitle", { plan })} action={<Link href="/settings/plan" className="btn btn-primary btn-sm">{t("checkout.return.toPlan")}</Link>}>
        {sub.currentPeriodEnd ? t("checkout.return.paidBody", { amount, date: formatFullDay(sub.currentPeriodEnd.toISOString().slice(0, 10)), ref: c.ref }) : t("checkout.return.paidBodyNoDate", { amount, ref: c.ref })}
      </Banner>
    );
  }
  if (c.status === "failed" || c.status === "expired" || c.status === "cancelled") {
    return (
      <Banner tone="late" title={t("checkout.return.failedTitle")} action={<Link href="/settings/plan/plans" className="btn btn-primary btn-sm">{t("checkout.return.tryAgain")}</Link>}>
        {t("checkout.return.failedBody", { ref: c.ref })}
      </Banner>
    );
  }
  return (
    <Banner
      tone="due"
      role="status"
      title={t("checkout.return.waitingTitle")}
      action={
        <>
          {c.payUrl && (
            <a href={c.payUrl} className="btn btn-sm">
              {t("checkout.open.cardContinue")}
            </a>
          )}
          {back}
        </>
      }
    >
      {t("checkout.return.waitingBody", { ref: c.ref, amount })}
      <CheckStepper />
    </Banner>
  );
}
