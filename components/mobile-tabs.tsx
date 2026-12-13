"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { LayoutGrid, Plus, type LucideIcon } from "lucide-react";
import { CreateSheet } from "./create-sheet";
import { NAV_ICONS } from "./nav-icons";
import { haptic } from "@/lib/haptics";
import { allItems, APP_GROUPS, isActive, tabsFor, type WorkspaceKind } from "@/lib/nav";
import { closedWhenLocked } from "@/lib/locked-paths";
import { tourSpot } from "@/lib/tour";
import { t, type MessageKey } from "@/lib/i18n";

type TabDef = { href: string; label: MessageKey; icon: LucideIcon };

/** The tabs for a kind of workspace (lib/nav.ts tabsFor): their names and icons come from the nav. */
function tabsOf(kind: WorkspaceKind, hidden: string[] = []): TabDef[] {
  const items = allItems(APP_GROUPS);
  // A page the person hid from their sidebar isn't a tab either (Home and More always are).
  return tabsFor(kind).filter((href) => !hidden.includes(href)).map((href) => {
    if (href === "/more") return { href, label: "nav.more", icon: LayoutGrid };
    const item = items.find((i) => i.href === href)!;
    return { href, label: item.label, icon: NAV_ICONS[item.icon] };
  });
}

type Props = { pathname: string; badges: Partial<Record<string, ReactNode>>; kind: WorkspaceKind; locked?: boolean; hidden?: string[] };

export function MobileTabs(props: Omit<Props, "pathname">) {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  // A view switch, tab row or stage rail too wide for the screen scrolls to its current choice.
  useEffect(() => {
    document.querySelectorAll<HTMLElement>(".seg, .tabs, [data-rail]").forEach((row) => {
      const current = row.querySelector<HTMLElement>('[aria-current="page"], [aria-current="step"], [aria-checked="true"], [aria-selected="true"]');
      if (!current || row.scrollWidth <= row.clientWidth) return;
      const r = row.getBoundingClientRect();
      const c = current.getBoundingClientRect();
      row.scrollLeft += c.left + c.width / 2 - (r.left + r.width / 2);
    });
  }, [pathname, search]);

  return <MobileTabsFrame pathname={pathname} {...props} />;
}

/**
 * The phone's navigation under `md`: a floating frosted pill with Home, Today
 * (My work in a team), Pipeline (Inbox in a team) and More, a highlight that slides to the current one, and the +
 * (Create) as its own round button beside it.
 */
export function MobileTabsFrame({ pathname, badges, kind, locked = false, hidden = [] }: Props) {
  const TABS = tabsOf(kind, hidden);
  const [creating, setCreating] = useState(false);
  const current = pathname ? TABS.findIndex((tab) => isActive(pathname, tab.href)) : -1;
  // Anything the tabs don't hold (Money, Pipeline, a client…) lives under More.
  const index = current >= 0 ? current : pathname ? TABS.length - 1 : -1;
  return (
    <>
      <div className="phone-bar pointer-events-none fixed inset-x-0 bottom-0 z-30 flex items-end gap-2.5 px-[max(0.75rem,env(safe-area-inset-left))] pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
        <nav
          aria-label={t("nav.tabs")}
          className="glass-bar pointer-events-auto relative flex h-[62px] flex-1 items-stretch rounded-full p-1"
        >
          {index >= 0 && (
            <span
              aria-hidden
              className="absolute inset-y-1 left-1 rounded-full bg-primary/12 transition-transform duration-300 ease-[cubic-bezier(.3,1.3,.5,1)] motion-reduce:transition-none"
              style={{ width: `calc((100% - 8px) / ${TABS.length})`, transform: `translateX(${index * 100}%)` }}
            />
          )}
          {TABS.map((tab, i) => {
            const active = i === index;
            // Locked (PQA.F17): the tab stays in place, dimmed, instead of bouncing to Plan.
            if (closedWhenLocked(tab.href, locked)) {
              return (
                <span key={tab.href} aria-disabled="true" className="relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[10.5px] font-semibold tracking-[-0.01em] text-muted opacity-45 select-none">
                  <tab.icon size={23} strokeWidth={1.9} aria-hidden />
                  {t(tab.label)}
                  <span className="sr-only">{t("nav.locked")}</span>
                </span>
              );
            }
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                data-tour={tourSpot(tab.href)}
                onClick={() => haptic()}
                className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[10.5px] font-semibold tracking-[-0.01em] transition-colors select-none active:scale-95 ${
                  active ? "text-primary" : "text-muted"
                }`}
              >
                <span className="relative">
                  <tab.icon size={23} strokeWidth={active ? 2.4 : 1.9} aria-hidden />
                  {badges[tab.href]}
                </span>
                {t(tab.label)}
              </Link>
            );
          })}
        </nav>
        <button
          type="button"
          onClick={() => {
            haptic();
            setCreating(true);
          }}
          aria-label={t("nav.create")}
          aria-haspopup="dialog"
          className="pointer-events-auto flex size-[62px] shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-on-primary shadow-[0_10px_24px_-8px_rgb(79_70_229/0.6)] transition-transform duration-150 active:scale-90 motion-reduce:active:scale-100"
        >
          <Plus size={28} strokeWidth={2.4} aria-hidden />
        </button>
      </div>
      {creating && <CreateSheet open onClose={() => setCreating(false)} />}
    </>
  );
}

/** A count on a tab icon. Hidden at zero. */
export function TabBadge({ count, tone = "plain" }: { count: number; tone?: "plain" | "alert" }) {
  if (!count) return null;
  return (
    <>
      <span
        aria-hidden
        className={`num absolute -top-1.5 -right-2.5 min-w-[18px] rounded-full px-1 text-center text-[11px] leading-[18px] font-semibold ring-2 ring-surface ${
          tone === "alert" ? "bg-late text-white" : "bg-primary text-on-primary"
        }`}
      >
        {count > 99 ? "99+" : count}
      </span>
      <span className="sr-only">{t("nav.needAttention", { count })}</span>
    </>
  );
}
