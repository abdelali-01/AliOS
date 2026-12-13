"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { Banner } from "../ui/banner";
import { useStored } from "@/lib/hooks/use-stored";
import { openUpgrade } from "./open-upgrade";
import { t } from "@/lib/i18n";

/** Monday of this week, so a dismissed nudge comes back next week. */
function weekKey() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** The usage nudge's banner (./usage-nudge.tsx): upgrade, see plans, or hide it for the week. */
export function NudgeBanner({ id, full, title, body, upgrade }: { id: string; full: boolean; title: string; body: string; upgrade: boolean }) {
  const key = `alios-nudge-${id}`;
  const week = weekKey();
  // Hidden until the stored choice is read, so a dismissed nudge never flashes.
  const [hiddenFor, setHiddenFor] = useStored(key, week);
  if (hiddenFor === week) return null;
  return (
    <Banner
      role="status"
      tone={full ? "late" : "due"}
      title={title}
      className="mb-6"
      action={
        <>
          {upgrade ? (
            <button type="button" onClick={() => openUpgrade()} className="btn btn-primary btn-sm">
              {t("limits.upgrade")}
            </button>
          ) : (
            <Link href="/settings/plan/plans" className="btn btn-sm">
              {t("limits.seePlans")}
            </Link>
          )}
          <button type="button" onClick={() => setHiddenFor(week)} aria-label={t("nudge.hide")} className="icon-btn hit size-8">
            <X size={16} aria-hidden />
          </button>
        </>
      }
    >
      {body}
    </Banner>
  );
}
