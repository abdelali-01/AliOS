import type { Subscription, Offer } from "@/lib/db/schema";
import { monthlyValue } from "@/lib/admin-data";
import { describeOffer } from "@/lib/offers";
import { checkoutAmount } from "@/lib/checkout";
import { founderWindow } from "@/lib/founder";
import { waitingPromoFor } from "@/lib/promo";
import type { PaymentPrices } from "@/lib/manual-payment";
import { PaymentFields } from "./payment-fields";
import { extendTrialAction, grantOfferAction, recordPaymentAction, setLockedAction } from "@/app/actions/admin";
import { FigureStrip } from "@/components/ui/figure";
import { formatMoney } from "@/lib/format";
import { PLANS, isPlanId, type PlanId } from "@/lib/plans";
import { standingOf } from "@/lib/standing";
import { AdminActionButton } from "./action-button";
import { StandingPill, day } from "./parts";
import { t } from "@/lib/i18n";

// One person's subscription in the admin console (plans are per person,
// migration 0033): its figures, and the manual actions on it (P7.3, P7.9).
// The actions name a workspace billed to that person (lib/payments.ts acts on
// the subscription it's billed to), so the user page and a workspace's page
// share them.

type Props = {
  sub: Subscription;
  /** A workspace billed to this subscription: the actions' target. */
  workspaceId: string;
  /** Who the dialogs name: the person, or the workspace. */
  name: string;
  /** The plans it can be on: Team with a team of their own, else Solo and Pro. */
  plans: PlanId[];
  now: Date;
  /** Members of their team, for seats used. */
  seatsUsed?: number;
};

export function SubscriptionFigures({ sub, now, seatsUsed }: Pick<Props, "sub" | "now" | "seatsUsed">) {
  const standing = standingOf(sub, now);
  const until = standing === "trial" || standing === "trial_ended" ? sub.trialEndsAt : sub.currentPeriodEnd;
  const plan = isPlanId(sub.plan) ? PLANS[sub.plan].name : sub.plan;
  const seats = sub.plan === "team" ? (seatsUsed !== undefined ? t("admin.subscriptions.seatsUsed", { used: seatsUsed, n: sub.seats }) : t("admin.workspaces.seats", { n: sub.seats })) : null;
  return (
    <FigureStrip
      figures={[
        { label: t("admin.workspaces.plan"), value: plan, sub: [t(sub.period === "year" ? "admin.periods.year" : "admin.periods.month"), seats].filter(Boolean).join(" · ") },
        { label: t("admin.workspaces.standing"), value: <StandingPill standing={standing} /> },
        { label: t("admin.workspaces.until"), value: until ? day(until) : "—", tone: until && until < now ? "late" : undefined },
        {
          label: t("admin.subscriptions.monthly"),
          value: standing === "paid" || standing === "grace" ? formatMoney(monthlyValue(sub, now), "DZD") : "—",
          sub:
            [
              sub.customPrice !== null ? t("admin.offers.describe.price", { n: sub.customPrice }) : null,
              sub.discountPct && (!sub.discountUntil || sub.discountUntil > now)
                ? sub.discountUntil
                  ? t("admin.workspaces.discountUntil", { n: sub.discountPct, date: day(sub.discountUntil) })
                  : t("admin.offers.describe.percent", { n: sub.discountPct })
                : null,
            ]
              .filter(Boolean)
              .join(" · ") || undefined,
        },
      ]}
    />
  );
}

export async function SubscriptionActions({ sub, workspaceId, name, plans, now, offers }: Props & { offers: Offer[] }) {
  // What a manual payment suggests (P7.3, 2026-12-06): the payer's own checkout price for each plan and
  // period (offers and the founder price included), less a code waiting for their next payment.
  const [founder, waiting] = await Promise.all([founderWindow(), waitingPromoFor(sub.userId)]);
  const prices: PaymentPrices = Object.fromEntries(
    plans.map((p) => [p, { month: checkoutAmount(p, "month", 1, sub, now, founder), year: checkoutAmount(p, "year", 1, sub, now, founder), perSeat: PLANS[p].perSeat }]),
  );
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <AdminActionButton
        label={t("admin.payments.record")}
        title={t("admin.payments.recordTitle", { name })}
        description={t("admin.payments.recordHint")}
        action={recordPaymentAction}
        fields={{ workspaceId }}
        submit={t("admin.payments.record")}
        successText={t("admin.payments.recorded")}
      >
        <PaymentFields plans={plans} prices={prices} plan={isPlanId(sub.plan) && plans.includes(sub.plan) ? sub.plan : plans[0]} period={sub.period === "year" ? "year" : "month"} seats={sub.seats} waiting={waiting} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="label" htmlFor="pay-method">
              {t("admin.payments.method")}
            </label>
            <select id="pay-method" name="method" className="input" defaultValue="transfer">
              {(["transfer", "cash", "other"] as const).map((m) => (
                <option key={m} value={m}>
                  {t(`admin.payments.methods.${m}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="space-y-1.5">
          <label className="label" htmlFor="pay-note">
            {t("admin.payments.note")}
          </label>
          <input id="pay-note" name="note" maxLength={120} className="input" placeholder={t("admin.payments.notePlaceholder")} autoComplete="off" />
        </div>
      </AdminActionButton>
      {sub.status === "trialing" && (
        <AdminActionButton
          label={t("admin.trial.extend")}
          title={t("admin.trial.extendTitle", { name })}
          description={t("admin.trial.extendHint", { date: sub.trialEndsAt ? day(sub.trialEndsAt) : "—" })}
          action={extendTrialAction}
          fields={{ workspaceId }}
          submit={t("admin.trial.extend")}
          successText={t("admin.trial.extended")}
        >
          <div className="space-y-1.5">
            <label className="label" htmlFor="trial-days">
              {t("admin.trial.days")}
            </label>
            <input id="trial-days" name="days" type="number" required min={1} max={365} step={1} defaultValue={7} inputMode="numeric" className="input w-32" />
          </div>
        </AdminActionButton>
      )}
      <AdminActionButton
        label={t("admin.offers.apply")}
        title={t("admin.offers.applyTitle", { name })}
        description={t("admin.offers.applyHint")}
        action={grantOfferAction}
        fields={{ workspaceId }}
        submit={t("admin.offers.applySubmit")}
        successText={t("admin.offers.applied")}
      >
        {offers.length === 0 ? (
          <p className="text-[13.5px] text-muted">{t("admin.offers.noneActive")}</p>
        ) : (
          <div className="space-y-1.5">
            <label className="label" htmlFor="grant-offer">
              {t("admin.offers.which")}
            </label>
            <select id="grant-offer" name="offerId" required className="input">
              {offers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} · {describeOffer(o)}
                </option>
              ))}
            </select>
          </div>
        )}
      </AdminActionButton>
      {sub.status === "locked" ? (
        <AdminActionButton
          label={t("admin.lock.unlock")}
          title={t("admin.lock.unlockTitle", { name })}
          description={t("admin.lock.unlockHint")}
          action={setLockedAction}
          fields={{ workspaceId, locked: "0" }}
          submit={t("admin.lock.unlock")}
          successText={t("admin.lock.unlocked")}
        />
      ) : (
        <AdminActionButton
          label={t("admin.lock.lock")}
          title={t("admin.lock.lockTitle", { name })}
          description={t("admin.lock.lockHint")}
          action={setLockedAction}
          fields={{ workspaceId, locked: "1" }}
          submit={t("admin.lock.lock")}
          successText={t("admin.lock.locked")}
          danger
        />
      )}
    </div>
  );
}
