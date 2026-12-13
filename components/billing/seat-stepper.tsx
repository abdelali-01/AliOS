"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { changePlanAction } from "@/app/actions/billing";
import { ActionForm, SubmitButton } from "../action-form";
import { Modal } from "../ui/modal";
import { NumberStepper } from "../ui/number-stepper";
import { CheckoutFlow } from "./checkout-flow";
import { formatMoney } from "@/lib/format";
import { t } from "@/lib/i18n";

/**
 * Team's seats (P5.10), on its plan card: a stepper that can't go below the
 * seats in use (members and open invites) or Team's minimum, the total updating
 * as you count, then a confirm that says what it costs and when it applies.
 */
export function SeatStepper({
  period,
  pricePerSeat,
  min,
  inUse,
  current,
  currentPeriod,
  trial,
  max,
  renewDate,
  perSeat,
  ended = false,
  live = false,
}: {
  period: "month" | "year";
  /** Team's price for one seat, by period, in DZD. */
  pricePerSeat: { month: number; year: number };
  /** The lowest the stepper goes: Team's minimum or the seats in use, whichever is more. */
  min: number;
  inUse: number;
  /** The seats paid for now. */
  current: number;
  currentPeriod: "month" | "year";
  trial: boolean;
  max: number;
  /** When the period would renew if changed today: "25 Dec 2026". */
  renewDate: string;
  /** What one seat adds: "10 open projects", "3 GB". */
  perSeat: { projects: string; storage: string };
  /** The paid period is over (grace or locked): the current seats can be renewed as they are. */
  ended?: boolean;
  /** BILLING_MODE=live: confirming means paying (P5.4), in the same dialog. */
  live?: boolean;
}) {
  const router = useRouter();
  const [n, setN] = useState(Math.max(current, min));
  const [open, setOpen] = useState(false);
  const total = formatMoney(pricePerSeat[period] * n, "DZD");
  const periodWord = t(period === "year" ? "plan.perYearShort" : "plan.perMonthShort");
  // After the paid period ends (grace or locked), the same seats renew it (PQA.F14).
  const same = !trial && n === current && period === currentPeriod;
  const unchanged = same && !ended;

  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-center justify-between gap-3">
          <span id="seats-label" className="text-[13.5px] font-medium">
            {t("billing.seats.label")}
          </span>
          <NumberStepper value={n} onChange={setN} min={min} max={max} labelId="seats-label" lessLabel={t("billing.seats.less")} moreLabel={t("billing.seats.more")} />
        </div>
        <p className="mt-1 text-[12.5px] text-muted">
          {t("billing.seats.inUse", { n: inUse })}
          {/* The stepper stops at the seats in use: say how to go lower, even while locked (PQA.F16). */}
          {inUse >= min && (
            <>
              {" · "}
              <Link href="/settings/members" className="underline underline-offset-2 hover:text-ink">
                {t("billing.seats.fewer")}
              </Link>
            </>
          )}
        </p>
        <p aria-live="polite" className="num mt-2 text-[14px] font-semibold">
          {t("billing.seats.total", { price: total, period: periodWord, n })}
        </p>
      </div>

      <button type="button" onClick={() => setOpen(true)} disabled={unchanged} className="btn btn-primary w-full disabled:opacity-50">
        {unchanged ? t("billing.seats.same") : same ? t("billing.seats.renew", { n }) : trial ? t("billing.seats.choose", { n }) : t("billing.seats.update", { n })}
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title={t(same ? "billing.seats.renewTitle" : "billing.seats.confirmTitle", { n })} description={t("billing.seats.confirmBody", { n, price: `${total} ${periodWord}`, ...perSeat })}>
        {live ? (
          <CheckoutFlow plan="team" period={period} seats={n} startsLine={trial ? t("billing.seats.fromTrial", { n }) : t("billing.seats.startsToday", { date: renewDate })} onCancel={() => setOpen(false)} />
        ) : (
          <>
        <p className="text-[14px]">{trial ? t("billing.seats.fromTrial", { n }) : t("billing.seats.startsToday", { date: renewDate })}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost">
            {t("billing.confirm.cancel")}
          </button>
          <ActionForm
            action={changePlanAction}
            onSuccess={() => {
              setOpen(false);
              router.refresh();
            }}
          >
            <input type="hidden" name="plan" value="team" />
            <input type="hidden" name="period" value={period} />
            <input type="hidden" name="seats" value={n} />
            <SubmitButton pendingText={t("billing.switching")}>{same ? t("billing.seats.renew", { n }) : trial ? t("billing.seats.choose", { n }) : t("billing.seats.update", { n })}</SubmitButton>
          </ActionForm>
        </div>
          </>
        )}
      </Modal>
    </div>
  );
}
