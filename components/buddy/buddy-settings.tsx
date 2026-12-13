"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { setBuddyCalm } from "@/app/actions/buddy";
import { buddyGoHome } from "@/lib/face";
import { daysTogether, levelFor, LEVELS } from "@/lib/buddy/friendship";
import { t } from "@/lib/i18n";
import { FieldGroup } from "../ui/field-group";
import { Face } from "../face";
import { BuddyName } from "./buddy-card";
import { getProfile, getServerProfile, subscribeBuddy } from "./registry";
import { buddyName } from "@/lib/buddy/name";

/** Settings → Appearance: its name, calm mode, how long you've been together, and back to its dock. */
export function BuddySettings({ metAt, calm: initialCalm, name: initialName }: { metAt: string; calm: boolean; name: string | null }) {
  const profile = useSyncExternalStore(subscribeBuddy, getProfile, getServerProfile);
  const name = profile?.name ?? buddyName(initialName);
  const [calm, setCalm] = useState(initialCalm);
  const [, start] = useTransition();
  const days = daysTogether(new Date(metAt), new Date());
  const level = LEVELS.find((l) => l.level === levelFor(days))!;

  const toggle = (on: boolean) => {
    setCalm(on);
    window.dispatchEvent(new CustomEvent("alios:buddy-calm", { detail: { on } }));
    start(() => setBuddyCalm(on));
  };
  const backToBed = () => {
    window.dispatchEvent(new Event("alios:buddy-forget"));
    buddyGoHome();
  };

  return (
    <FieldGroup title={t("buddy.settings.title")} description={t("buddy.settings.body")}>
      <div className="flex items-center gap-3 rounded-xl border border-line p-3">
        <Face size={40} />
        <div className="min-w-0">
          <BuddyName name={name} size="settings" />
          <p className="text-[13px] text-muted">{t("buddy.settings.together", { days: String(days), level: t(`buddy.settings.levels.${level.key}`) })}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line p-3">
        <label htmlFor="buddy-calm" className="cursor-pointer">
          <span className="block font-medium">{t("buddy.settings.calm")}</span>
          <span className="block text-[13px] text-muted">{t("buddy.settings.calmHint")}</span>
        </label>
        <input id="buddy-calm" type="checkbox" role="switch" checked={calm} onChange={(e) => toggle(e.target.checked)} className="switch" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line p-3">
        <span className="text-[13px] text-muted">{t("buddy.settings.backToBedHint")}</span>
        <button type="button" onClick={backToBed} className="btn btn-sm">
          {t("buddy.settings.backToBed")}
        </button>
      </div>
    </FieldGroup>
  );
}
