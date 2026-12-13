"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { Banner } from "./ui/banner";
import { bannerTone, type StandingInfo } from "@/lib/standing";
import { t } from "@/lib/i18n";
import { useStored } from "@/lib/hooks/use-stored";

const KEY = "alios-status-banner";
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Where the workspace's plan stands, above every page (P3.10): a trial's last
 * days, a trial or period that ended, the grace period, a locked workspace.
 * Quiet otherwise. It can be hidden for the day, except when locked. Owners
 * and admins get the button to the plan; members are told to ask them.
 */
export function WorkspaceStatusBanner({
  standing: info,
  canManage,
  workspaceId,
  workspaceName,
}: {
  standing: StandingInfo;
  canManage: boolean;
  /** Each workspace's banner is hidden on its own: hiding Personal's trial doesn't hide a team's. */
  workspaceId: string;
  /** Named in the title, so it's clear which workspace's plan this is. */
  workspaceName: string;
}) {
  const pathname = usePathname();
  const tone = bannerTone(info);
  const stamp = `${today()}:${info.standing}`;
  // Hidden until the stored choice is read, so a dismissed banner never flashes.
  const [dismissed, setDismissed] = useStored(`${KEY}:${workspaceId}`, stamp);
  const hidden = dismissed === stamp;

  const locked = info.standing === "locked";
  // The plan page already says it all.
  if (!tone || pathname.startsWith("/settings/plan") || (hidden && !locked)) return null;

  const n = info.daysLeft ?? 0;
  const workspace = workspaceName;
  const title =
    info.standing === "trial"
      ? n <= 1
        ? t("standing.trialLastDay", { workspace })
        : t("standing.trialEnds", { n, workspace })
      : info.standing === "paid"
        ? n <= 1
          ? t("standing.periodLastDay", { workspace })
          : t("standing.periodEnds", { n, workspace })
        : t(`standing.${info.standing}`, { workspace });
  const body = canManage ? t(locked ? "standing.lockedBody" : "standing.choose") : t("standing.askOwner");

  return (
    <div className="px-4 pt-3 sm:px-6 lg:px-10">
      <Banner
        role="status"
        tone={tone}
        title={title}
        action={
          <>
            {canManage && (
              <Link href="/settings/plan/plans" className="btn btn-primary btn-sm">
                {info.standing === "trial" || info.standing === "trial_ended" ? t("standing.choosePlan") : t("standing.renew")}
              </Link>
            )}
            {!locked && (
              <button
                type="button"
                onClick={() => setDismissed(stamp)}
                aria-label={t("standing.hide")}
                className="icon-btn hit size-8"
              >
                <X size={16} aria-hidden />
              </button>
            )}
          </>
        }
      >
        {body}
      </Banner>
    </div>
  );
}
