"use client";

import { useEffect, useState } from "react";
import { Check, Users } from "lucide-react";
import { createWorkspace } from "@/app/actions/workspaces";
import { ActionForm, SubmitButton } from "../action-form";
import { Modal } from "../ui/modal";
import { NumberStepper } from "../ui/number-stepper";
import { formatBytes } from "@/lib/files";
import { formatMoney } from "@/lib/format";
import { PLANS } from "@/lib/plans";
import { t } from "@/lib/i18n";

const EVENT = "alios:create-team";
const MAX_SEATS = 50;

/** Opens "Start a team workspace": every team workspace is its own Team plan, paid from the start. */
export function openCreateTeam() {
  window.dispatchEvent(new Event(EVENT));
}

/**
 * Starting a team workspace is buying Team (Ali, 2026-11-25): its name and
 * colour, the seats (2 at least), the period, the price as you count, then
 * create. Mounted once in the shell; opened from the workspace switcher, the
 * Plan page and Settings → Workspaces.
 */
export function CreateTeamDialog({ mode, colors }: { mode: "free" | "live" | "off"; colors: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const [seats, setSeats] = useState(PLANS.team.minSeats);
  const [period, setPeriod] = useState<"month" | "year">("year");

  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);

  const team = PLANS.team;
  const total = formatMoney(team.price[period] * seats, "DZD");
  const periodWord = t(period === "year" ? "plan.perYearShort" : "plan.perMonthShort");

  return (
    <Modal open={open} onClose={() => setOpen(false)} title={t("lifecycle.create.title")} description={t("lifecycle.create.description")}>
      <ActionForm action={createWorkspace} className="space-y-5">
        <div>
          <label htmlFor="team-name" className="label">
            {t("team.workspaces.name")}
          </label>
          <input id="team-name" name="name" required maxLength={60} placeholder={t("team.workspaces.namePlaceholder")} className="input" />
        </div>

        <fieldset>
          <legend className="label">{t("team.workspaces.color")}</legend>
          <div className="flex flex-wrap gap-2">
            {colors.map((c, i) => (
              <label key={c} className="cursor-pointer">
                <input type="radio" name="color" value={c} defaultChecked={i === 1} className="peer sr-only" />
                <span aria-hidden className="block size-8 rounded-full ring-offset-2 ring-offset-surface peer-checked:ring-2 peer-checked:ring-ink peer-focus-visible:ring-2 peer-focus-visible:ring-primary" style={{ background: c }} />
                <span className="sr-only">{c}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="rounded-xl border border-line p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p id="team-seats" className="font-medium">
                {t("billing.seats.label")}
              </p>
              <p className="text-[12.5px] text-muted">{t("lifecycle.create.seatsHint", { n: team.minSeats })}</p>
            </div>
            <NumberStepper value={seats} onChange={setSeats} min={team.minSeats} max={MAX_SEATS} labelId="team-seats" lessLabel={t("billing.seats.less")} moreLabel={t("billing.seats.more")} />
          </div>
          <div role="radiogroup" aria-label={t("plan.periodLabel")} className="seg mt-4 flex w-full gap-1 rounded-xl bg-tint p-1">
            {(["month", "year"] as const).map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={period === p}
                onClick={() => setPeriod(p)}
                className={`flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg text-[13.5px] font-medium ${period === p ? "bg-surface text-ink shadow-[0_1px_2px_rgb(15_14_26/0.08)]" : "text-muted hover:text-ink"}`}
              >
                {t(p === "year" ? "plan.yearly" : "plan.monthly")}
                {p === "year" && <span className="rounded-full bg-good-soft px-1.5 text-[11px] font-semibold text-good">{t("plan.twoFree")}</span>}
              </button>
            ))}
          </div>
          <p aria-live="polite" className="num mt-3 font-display text-[20px] font-semibold">
            {t("billing.seats.total", { price: total, period: periodWord, n: seats })}
          </p>
          <ul className="mt-3 space-y-1.5 text-[13px]">
            {[
              t("lifecycle.create.perSeat", { projects: team.projects, storage: formatBytes(team.storage) }),
              t("plan.teamCard.invite"),
              t("plan.teamCard.assign"),
              t("lifecycle.create.separate"),
            ].map((f) => (
              <li key={f} className="flex items-start gap-2">
                <Check size={14} aria-hidden className="mt-0.5 shrink-0 text-good" /> {f}
              </li>
            ))}
          </ul>
        </div>

        <input type="hidden" name="seats" value={seats} />
        <input type="hidden" name="period" value={period} />
        {mode !== "free" && <p className="text-[13px] text-muted">{t("billing.paySoon")}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost">
            {t("billing.confirm.cancel")}
          </button>
          {mode === "free" ? (
            <SubmitButton pendingText={t("team.workspaces.creating")}>
              <Users size={15} aria-hidden /> {t("lifecycle.create.submit", { price: total, period: periodWord })}
            </SubmitButton>
          ) : (
            <button type="button" disabled className="btn btn-primary">
              {t("lifecycle.create.submit", { price: total, period: periodWord })}
            </button>
          )}
        </div>
      </ActionForm>
    </Modal>
  );
}

/** The button that opens it. `autoOpen` opens it on arrival (?create=1, from the admin console's switcher). */
export function CreateTeamButton({ className = "btn btn-primary", autoOpen = false }: { className?: string; autoOpen?: boolean }) {
  useEffect(() => {
    if (autoOpen) openCreateTeam();
  }, [autoOpen]);
  return (
    <button type="button" onClick={() => openCreateTeam()} className={className}>
      <Users size={15} aria-hidden /> {t("lifecycle.create.open")}
    </button>
  );
}
