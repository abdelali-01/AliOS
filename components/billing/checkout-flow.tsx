"use client";

import { useEffect, useState, useTransition } from "react";
import { Check, CreditCard, Landmark, LockKeyhole } from "lucide-react";
import { checkoutQuoteAction, payByCardAction, startManualAction, type CheckoutQuote } from "@/app/actions/checkout";
import type { ManualDetails } from "@/lib/checkout";
import { ActionForm, SubmitButton } from "../action-form";
import { ManualPayPanel } from "./manual-pay-panel";
import { BlockSkeleton } from "../ui/skeletons";
import { t } from "@/lib/i18n";

type Method = "slickpay" | "manual";

/**
 * Paying for a plan (P5.4), inside the plan's confirm dialog when BILLING_MODE
 * is live: the steps (Plan, Pay, Done), then the two ways to pay as radio tiles.
 * Card goes to SATIM's page through SlickPay; BaridiMob / CCP shows the account
 * and the reference and takes the receipt. The amount always comes from the
 * server, never from the page.
 */
export function CheckoutFlow({ plan, period, seats, startsLine, onCancel }: { plan: string; period: "month" | "year"; seats?: number; startsLine: string; onCancel: () => void }) {
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [method, setMethod] = useState<Method | null>(null);
  const [manual, setManual] = useState<ManualDetails | null>(null);
  const [manualError, setManualError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [starting, start] = useTransition();

  useEffect(() => {
    let live = true;
    checkoutQuoteAction({ plan, period, seats }).then((q) => {
      if (!live) return;
      setQuote(q);
      if (!("error" in q)) setMethod(q.card ? "slickpay" : q.manual ? "manual" : null);
    });
    return () => {
      live = false;
    };
  }, [plan, period, seats]);

  if (!quote) return <BlockSkeleton height={192} />;
  if ("error" in quote)
    return (
      <div className="space-y-4">
        <p role="alert" className="rounded-xl bg-late-soft px-4 py-3 text-[13.5px]">
          {quote.error}
        </p>
        <div className="flex justify-end">
          <button type="button" onClick={onCancel} className="btn btn-ghost">
            {t("billing.confirm.cancel")}
          </button>
        </div>
      </div>
    );

  const step = done ? 2 : 1;
  return (
    <div className="space-y-5">
      <Stepper current={step} />

      {done ? (
        <Done ref_={manual?.ref ?? ""} onClose={onCancel} />
      ) : manual ? (
        <ManualPayPanel details={manual} onSubmitted={() => setDone(true)} />
      ) : (
        <>
          <div className="flex items-baseline justify-between gap-3 rounded-xl bg-tint px-4 py-3">
            <span className="text-[13.5px] text-muted">{startsLine}</span>
            <span className="num shrink-0 font-display text-[20px] font-semibold">{quote.amountText}</span>
          </div>
          {quote.promoText && <p className="-mt-1 text-[12.5px] text-muted">{t("checkout.promoApplied", { amount: quote.promoText.amount, code: quote.promoText.code })}</p>}

          {!quote.card && !quote.manual ? (
            <p role="alert" className="rounded-xl bg-due-soft px-4 py-3 text-[13.5px]">
              {t("checkout.errors.noMethod")}
            </p>
          ) : (
            <fieldset>
              <legend className="label mb-2">{t("checkout.howToPay")}</legend>
              <div className="grid gap-2">
                {quote.card && (
                  <MethodTile value="slickpay" current={method} onPick={setMethod} icon={<CreditCard size={20} aria-hidden />} title={t("checkout.card.title")} hint={t("checkout.card.hint")} badge={t("checkout.recommended")} />
                )}
                {quote.manual && <MethodTile value="manual" current={method} onPick={setMethod} icon={<Landmark size={20} aria-hidden />} title={t("checkout.manual.title")} hint={t("checkout.manual.hint")} />}
              </div>
            </fieldset>
          )}

          {method === "slickpay" && <CardForm plan={plan} period={period} seats={seats} amountText={quote.amountText} onCancel={onCancel} />}

          {method === "manual" && (
            <div className="space-y-3">
              {manualError && (
                <p role="alert" className="rounded-xl bg-late-soft px-4 py-3 text-[13.5px]">
                  {manualError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={onCancel} className="btn btn-ghost">
                  {t("billing.confirm.cancel")}
                </button>
                <button
                  type="button"
                  disabled={starting}
                  className="btn btn-primary"
                  onClick={() =>
                    start(async () => {
                      setManualError(null);
                      const r = await startManualAction({ plan, period, seats });
                      if ("error" in r) setManualError(r.error);
                      else setManual(r);
                    })
                  }
                >
                  {starting ? t("checkout.manual.starting") : t("checkout.manual.continue")}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function MethodTile({ value, current, onPick, icon, title, hint, badge }: { value: Method; current: Method | null; onPick: (m: Method) => void; icon: React.ReactNode; title: string; hint: string; badge?: string }) {
  const on = current === value;
  return (
    <label className={`relative flex min-h-16 cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors focus-within:ring-2 focus-within:ring-primary/40 ${on ? "border-primary bg-tint" : "border-line hover:bg-tint"}`}>
      <input type="radio" name="method" value={value} checked={on} onChange={() => onPick(value)} className="sr-only" />
      <span className={`mt-0.5 shrink-0 ${on ? "text-primary" : "text-muted"}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 text-[14.5px] font-semibold">
          {title}
          {badge && <span className="rounded-full bg-good-soft px-2 py-0.5 text-[11px] font-semibold text-good">{badge}</span>}
        </span>
        <span className="mt-0.5 block text-[13px] text-muted">{hint}</span>
      </span>
      <span aria-hidden className={`mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-primary bg-primary text-white" : "border-line-strong"}`}>
        {on && <Check size={12} strokeWidth={3} />}
      </span>
    </label>
  );
}

/** Card: nothing to fill in. SlickPay gets the account's name and email, and the card is typed on SATIM's page. */
function CardForm({ plan, period, seats, amountText, onCancel }: { plan: string; period: string; seats?: number; amountText: string; onCancel: () => void }) {
  return (
    <ActionForm action={payByCardAction} className="space-y-3">
      <input type="hidden" name="plan" value={plan} />
      <input type="hidden" name="period" value={period} />
      {seats !== undefined && <input type="hidden" name="seats" value={seats} />}
      <p className="flex items-start gap-2 text-[12.5px] text-muted">
        <LockKeyhole size={14} aria-hidden className="mt-0.5 shrink-0" /> {t("checkout.card.secure")}
      </p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn btn-ghost">
          {t("billing.confirm.cancel")}
        </button>
        <SubmitButton pendingText={t("checkout.card.opening")}>{t("checkout.card.pay", { amount: amountText })}</SubmitButton>
      </div>
    </ActionForm>
  );
}

/** Plan, Pay, Done: numbered dots joined by a line; finished ones show a tick. */
export function Stepper({ current }: { current: number }) {
  const labels = [t("checkout.steps.plan"), t("checkout.steps.pay"), t("checkout.steps.done")];
  return (
    <ol className="flex items-center gap-2 text-[12.5px]">
      {labels.map((label, i) => (
        <li key={label} aria-current={i === current ? "step" : undefined} className="flex flex-1 items-center gap-2 last:flex-none">
          <span
            className={`num flex size-6 shrink-0 items-center justify-center rounded-full text-[11.5px] font-semibold ${i < current ? "bg-good text-white" : i === current ? "bg-primary text-white ring-4 ring-primary/20" : "bg-tint text-muted"}`}
          >
            {i < current ? <Check size={13} strokeWidth={3} aria-hidden /> : i + 1}
          </span>
          <span className={i === current ? "font-semibold" : "text-muted"}>{label}</span>
          {i < labels.length - 1 && <span aria-hidden className={`h-px flex-1 ${i < current ? "bg-good" : "bg-line"}`} />}
        </li>
      ))}
    </ol>
  );
}

/** After a receipt: what happens next, so nobody wonders whether it worked. */
function Done({ ref_, onClose }: { ref_: string; onClose: () => void }) {
  const steps = [t("checkout.done.received"), t("checkout.done.checking"), t("checkout.done.active")];
  return (
    <div className="space-y-4">
      <div>
        <p className="font-display text-[18px] font-semibold">{t("checkout.done.title")}</p>
        <p className="mt-0.5 text-[13.5px] text-muted">{t("checkout.done.body", { ref: ref_ })}</p>
      </div>
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li key={s} className="flex items-center gap-3 text-[14px]">
            <span className={`flex size-6 shrink-0 items-center justify-center rounded-full ${i === 0 ? "bg-good text-white" : "bg-tint text-muted"}`}>{i === 0 ? <Check size={13} strokeWidth={3} aria-hidden /> : <span className="num text-[11.5px]">{i + 1}</span>}</span>
            <span className={i === 0 ? "font-medium" : "text-muted"}>{s}</span>
          </li>
        ))}
      </ol>
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className="btn btn-primary">
          {t("checkout.done.close")}
        </button>
      </div>
    </div>
  );
}
