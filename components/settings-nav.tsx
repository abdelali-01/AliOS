"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Lock } from "lucide-react";
import { closedWhenLocked } from "@/lib/locked-paths";
import { hubFor, type SettingsHub, type SettingsStatus } from "@/lib/settings-sections";
import { SETTINGS_ICONS } from "./settings-icons";
import { t } from "@/lib/i18n";

const DOT = { good: "bg-good", due: "bg-due", muted: "bg-line-strong" } as const;

/** The settings side menu: the seven hubs (2026-12-06). A hub opens on its first page this workspace can open. */
export function SettingsNav({ hubs, status, locked = false }: { hubs: SettingsHub[]; status: SettingsStatus; locked?: boolean }) {
  return <SettingsNavFrame pathname={usePathname()} hubs={hubs} status={status} locked={locked} />;
}

/** Hook-free render, also the fallback before the path is known. */
export function SettingsNavFrame({ pathname, hubs, status, locked = false, loading = false }: { pathname: string; hubs: SettingsHub[]; status: SettingsStatus; locked?: boolean; /** Before this workspace is known: names only, no links that could bounce. */ loading?: boolean }) {
  const active = hubFor(pathname)?.hub.id;
  return (
    <nav aria-label={t("settingsNav.label")}>
      <ul className="space-y-0.5">
        {hubs.map((hub) => {
          const Icon = SETTINGS_ICONS[hub.icon];
          const open = hub.items.find((i) => !closedWhenLocked(i.href, locked));
          const st = hub.items.map((i) => status[i.href]).find(Boolean);
          // Locked (PQA.F17): shown, not linked; it would only bounce to Plan.
          if (loading) {
            return (
              <li key={hub.id}>
                <span className="flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-[14px] text-muted">
                  <Icon size={16} aria-hidden />
                  <span className="min-w-0 flex-1">{hub.label}</span>
                </span>
              </li>
            );
          }
          if (!open) {
            return (
              <li key={hub.id}>
                <span aria-disabled="true" title={t("nav.locked")} className="flex min-h-10 cursor-not-allowed items-center gap-2.5 rounded-lg px-3 text-[14px] text-faint">
                  <Icon size={16} aria-hidden />
                  <span className="min-w-0 flex-1">{hub.label}</span>
                  <Lock size={13} aria-hidden className="shrink-0" />
                  <span className="sr-only">{t("nav.locked")}</span>
                </span>
              </li>
            );
          }
          const here = hub.id === active;
          return (
            <li key={hub.id}>
              <Link
                href={open.href}
                aria-current={here ? "page" : undefined}
                className={`flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-[14px] transition-colors ${here ? "bg-tint font-semibold text-primary" : "text-ink hover:bg-tint/60"}`}
              >
                <Icon size={16} aria-hidden className={here ? "text-primary" : "text-muted"} />
                <span className="min-w-0 flex-1">{hub.label}</span>
                {st && <span aria-hidden title={st.text} className={`size-1.5 shrink-0 rounded-full ${DOT[st.tone]}`} />}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
