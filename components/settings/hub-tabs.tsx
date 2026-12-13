"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Lock } from "lucide-react";
import { closedWhenLocked } from "@/lib/locked-paths";
import { headerStatus, hubFor, type SettingsHub, type SettingsStatus } from "@/lib/settings-sections";
import { SETTINGS_ICONS } from "@/components/settings-icons";
import { t } from "@/lib/i18n";

// The top of every settings page (2026-12-06): the hub it belongs to, as a
// header card (icon, name, one line, live status), and the hub's pages as tabs.
// The page's own heading follows, one level down (SettingsHeader).

const DOT = { good: "bg-good", due: "bg-due", muted: "bg-line-strong" } as const;

export function HubHeader({ hubs, status, locked = false }: { hubs: SettingsHub[]; status: SettingsStatus; locked?: boolean }) {
  const pathname = usePathname();
  const tabs = useRef<HTMLElement>(null);
  // On a phone the row scrolls: bring the current tab into view.
  useEffect(() => {
    tabs.current?.querySelector<HTMLElement>("[aria-current='page']")?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [pathname]);
  const found = hubFor(pathname);
  // The hub as this workspace sees it (Members only in a team, Commissions only for earners).
  const hub = found ? hubs.find((h) => h.id === found.hub.id) : null;
  if (!found || !hub) return null;
  const Icon = SETTINGS_ICONS[hub.icon];
  const st = headerStatus(status, found.tab.href);
  return (
    <div className="mb-8">
      <header className="settings-hub">
        <span aria-hidden className="settings-hub-icon">
          <Icon size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-[24px] leading-tight font-semibold tracking-[-0.02em] text-ink">{hub.label}</h1>
          <p className="mt-1 text-[14px] text-muted">{hub.blurb}</p>
        </div>
        {st && (
          <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-[12.5px] text-muted sm:flex">
            <span aria-hidden className={`size-1.5 rounded-full ${DOT[st.tone]}`} />
            {st.text}
          </span>
        )}
      </header>
      {hub.items.length > 1 && (
        <nav ref={tabs} aria-label={t("settingsNav.tabsLabel", { hub: hub.label })} className="settings-tabs">
          {hub.items.map((tab) => {
            // A page under a tab (the card payment's result) isn't that tab.
            const current = pathname === tab.href;
            const TabIcon = SETTINGS_ICONS[tab.icon];
            if (closedWhenLocked(tab.href, locked)) {
              return (
                <span key={tab.href} aria-disabled="true" title={t("nav.locked")} className="settings-tab is-locked">
                  <Lock size={13} aria-hidden />
                  {tab.short ?? tab.label}
                  <span className="sr-only">{t("nav.locked")}</span>
                </span>
              );
            }
            return (
              <Link key={tab.href} href={tab.href} aria-current={current ? "page" : undefined} className={`settings-tab${current ? " is-current" : ""}`}>
                <TabIcon size={15} aria-hidden />
                {tab.short ?? tab.label}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}

/** While the hub header loads: room for it on a hub's page, none on the index. */
export function HubHeaderFallback() {
  return hubFor(usePathname()) ? <div aria-hidden className="mb-8 h-[132px]" /> : null;
}
