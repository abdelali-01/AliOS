"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Check, Sparkles } from "lucide-react";
import { changePlanAction, upgradeContext, type UpgradeContext } from "@/app/actions/billing";
import { ActionForm, SubmitButton } from "../action-form";
import { Modal } from "../ui/modal";
import { ProgressMeter } from "../progress-meter";
import { BlockSkeleton } from "../ui/skeletons";
import { UPGRADE_EVENT } from "./open-upgrade";
import { t } from "@/lib/i18n";

/** Mounted once in the app shell; listens for openUpgrade() (./open-upgrade.ts). One dialog, the same everywhere. */
export function UpgradeDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string | undefined>();
  const [ctx, setCtx] = useState<UpgradeContext | null>(null);

  useEffect(() => {
    const on = (e: Event) => {
      setReason((e as CustomEvent<string | undefined>).detail);
      setCtx(null);
      setOpen(true);
      upgradeContext()
        .then(setCtx)
        .catch(() => setCtx(null));
    };
    window.addEventListener(UPGRADE_EVENT, on);
    return () => window.removeEventListener(UPGRADE_EVENT, on);
  }, []);

  const close = () => setOpen(false);

  return (
    <Modal open={open} onClose={close} title={ctx?.next ? t("billing.dialog.titleNext", { plan: ctx.next.name }) : t("billing.dialog.title")} description={reason}>
      {!ctx ? (
        <BlockSkeleton height={220} />
      ) : (
        <div className="space-y-5">
          <ul className="space-y-3">
            {ctx.meters.map((m) => {
              const full = m.used >= m.limit;
              return (
                <li key={m.key}>
                  <div className="mb-1 flex items-baseline justify-between gap-3 text-[13.5px]">
                    <span className="font-medium">{m.label}</span>
                    <span className={`num ${full ? "font-semibold text-late" : "text-muted"}`}>{m.text}</span>
                  </div>
                  <ProgressMeter value={Math.min(m.used, m.limit)} max={m.limit} label={m.label} tone={full ? "late" : "primary"} />
                </li>
              );
            })}
          </ul>

          {ctx.next && (
            <div className="rounded-xl border border-primary/30 bg-tint/50 p-4">
              <p className="flex items-center gap-2 font-semibold">
                <Sparkles size={16} aria-hidden className="text-primary" /> {t("billing.dialog.gives", { plan: ctx.next.name })}
              </p>
              <ul className="mt-2 space-y-1 text-[13.5px]">
                {ctx.next.gains.map((g) => (
                  <li key={g} className="flex items-start gap-2">
                    <Check size={15} aria-hidden className="mt-0.5 shrink-0 text-good" /> {g}
                  </li>
                ))}
              </ul>
              <p className="num mt-3 text-[13px] text-muted">{t("billing.dialog.price", { year: ctx.next.perYear, month: ctx.next.perMonth })}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Link href="/settings/plan/plans" onClick={close} className="btn btn-ghost mr-auto">
              {t("billing.dialog.allPlans")} <ArrowUpRight size={14} aria-hidden />
            </Link>
            <button type="button" onClick={close} className="btn">
              {t("billing.dialog.notNow")}
            </button>
            {ctx.next &&
              (!ctx.canManage ? (
                <p className="w-full text-right text-[13px] text-muted">{t("billing.askOwner")}</p>
              ) : ctx.mode === "live" ? (
                // Paying happens on the plan page (P5.4), where the plan's card opens the checkout.
                <Link href="/settings/plan/plans?period=year" onClick={close} className="btn btn-primary">
                  {t("billing.upgradeTo", { plan: ctx.next.name })}
                </Link>
              ) : ctx.mode !== "free" ? (
                <button type="button" disabled className="btn btn-primary" title={t("billing.paySoon")}>
                  {t("billing.upgradeTo", { plan: ctx.next.name })}
                </button>
              ) : (
                <ActionForm
                  action={changePlanAction}
                  onSuccess={() => {
                    close();
                    router.refresh();
                  }}
                >
                  <input type="hidden" name="plan" value={ctx.next.id} />
                  <input type="hidden" name="period" value="year" />
                  <SubmitButton pendingText={t("billing.switching")}>{t("billing.upgradeTo", { plan: ctx.next.name })}</SubmitButton>
                </ActionForm>
              ))}
          </div>
          {ctx.next && ctx.canManage && ctx.mode === "off" && <p className="text-right text-[12.5px] text-muted">{t("billing.paySoon")}</p>}
        </div>
      )}
    </Modal>
  );
}
