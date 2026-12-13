"use client";

import { useState } from "react";
import { PLANS, isPlanId } from "@/lib/plans";
import { formatMoney } from "@/lib/format";
import { suggestedPayment, type PaymentPrices } from "@/lib/manual-payment";
import { t } from "@/lib/i18n";

// Record a payment (admin console): plan, period and seats, and the amount they
// come to. The amount follows the choice (the payer's own checkout price, less
// a code waiting for their next payment) until the admin types their own.

export function PaymentFields({
  plans,
  prices,
  plan: initialPlan,
  period: initialPeriod,
  seats: initialSeats,
  waiting,
}: {
  plans: string[];
  prices: PaymentPrices;
  plan: string;
  period: "month" | "year";
  seats: number;
  waiting: { code: string; pct: number } | null;
}) {
  const [plan, setPlan] = useState(initialPlan);
  const [period, setPeriod] = useState<"month" | "year">(initialPeriod);
  const [seats, setSeats] = useState(initialSeats);
  const due = suggestedPayment(prices, { plan, period, seats, waitingPct: waiting?.pct });
  // What the admin typed, until they change plan, period or seats again.
  const [typed, setTyped] = useState<string | null>(null);
  const pick = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setTyped(null);
  };

  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label className="label" htmlFor="pay-plan">
            {t("admin.payments.plan")}
          </label>
          <select id="pay-plan" name="plan" className="input" value={plan} onChange={(e) => pick(setPlan)(e.target.value)}>
            {plans.map((p) => (
              <option key={p} value={p}>
                {isPlanId(p) ? PLANS[p].name : p}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="label" htmlFor="pay-period">
            {t("admin.payments.period")}
          </label>
          <select id="pay-period" name="period" className="input" value={period} onChange={(e) => pick(setPeriod)(e.target.value === "year" ? "year" : "month")}>
            <option value="month">{t("admin.periods.month")}</option>
            <option value="year">{t("admin.periods.year")}</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="label" htmlFor="pay-seats">
            {t("admin.payments.seats")}
          </label>
          <input id="pay-seats" name="seats" type="number" min={1} max={50} step={1} value={seats} onChange={(e) => pick(setSeats)(Number(e.target.value) || 1)} inputMode="numeric" className="input" />
        </div>
      </div>
      <p className="text-[12.5px] text-muted">{t("admin.payments.seatsHint")}</p>
      <div className="space-y-1.5">
        <label className="label" htmlFor="pay-amount">
          {t("admin.payments.amount")}
        </label>
        <input id="pay-amount" name="amount" type="number" required min={0} step={1} value={typed ?? (due ?? "")} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" className="input" />
        {due !== null && (
          <p className="text-[12.5px] text-muted" aria-live="polite">
            {t("admin.payments.amountHint", { price: formatMoney(due, "DZD") })}
            {waiting && <> {t("admin.payments.codeHint", { pct: waiting.pct, code: waiting.code })}</>}
          </p>
        )}
      </div>
    </>
  );
}
