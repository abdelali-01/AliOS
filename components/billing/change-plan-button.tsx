"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { changePlanAction } from "@/app/actions/billing";
import { ActionForm, SubmitButton } from "../action-form";
import { Modal } from "../ui/modal";
import { CheckoutFlow } from "./checkout-flow";
import { t } from "@/lib/i18n";

/**
 * A plan card's button (Settings → Plan and billing): it asks first, saying
 * what changes and when, and lists what has to go before a downgrade fits.
 * Nothing is switched without that confirm.
 */
export function ChangePlanButton({
  plan,
  planName,
  period,
  price,
  label,
  primary,
  startsLine,
  blockers,
  live = false,
}: {
  plan: string;
  planName: string;
  period: "month" | "year";
  /** "19 000 DA / year". */
  price: string;
  label: string;
  primary: boolean;
  /** When it starts: "Your free trial ends and Pro starts today." */
  startsLine: string;
  /** What doesn't fit this plan yet, one line each. */
  blockers: string[];
  /** BILLING_MODE=live: confirming means paying (P5.4), in the same dialog. */
  live?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`btn w-full ${primary ? "btn-primary" : ""}`}>
        {label}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t("billing.confirm.title", { plan: planName })} description={t("billing.confirm.price", { price })}>
        <div className="space-y-4">
          {blockers.length > 0 ? (
            <div className="rounded-xl bg-due-soft px-4 py-3 text-[13.5px]">
              <p className="mb-2 flex items-center gap-2 font-semibold">
                <CircleAlert size={16} aria-hidden className="text-due" /> {t("billing.confirm.firstTitle", { plan: planName })}
              </p>
              <ul className="list-disc space-y-1 pl-6 text-muted">
                {blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
              <p className="mt-2 text-[12.5px] text-muted">{t("billing.confirm.nothingLost")}</p>
            </div>
          ) : live ? (
            <CheckoutFlow plan={plan} period={period} startsLine={startsLine} onCancel={() => setOpen(false)} />
          ) : (
            <p className="text-[14px]">{startsLine}</p>
          )}
          {(!live || blockers.length > 0) && (
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost">
              {t("billing.confirm.cancel")}
            </button>
            {blockers.length === 0 && (
              <ActionForm
                action={changePlanAction}
                onSuccess={() => {
                  setOpen(false);
                  router.refresh();
                }}
              >
                <input type="hidden" name="plan" value={plan} />
                <input type="hidden" name="period" value={period} />
                <SubmitButton pendingText={t("billing.switching")}>{t("billing.confirm.go", { plan: planName })}</SubmitButton>
              </ActionForm>
            )}
          </div>
          )}
        </div>
      </Modal>
    </>
  );
}
