"use client";

import { Suspense, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { FolderKanban, Lightbulb, ListPlus, Menu as MenuIcon, Play, Plus, Search, UserPlus } from "lucide-react";
import { openPalette } from "./command-palette";
import { BuddyBed } from "./buddy/buddy-bed";
import { BreadcrumbsSkeleton, PageCrumbs } from "./breadcrumbs";
import { Menu, MenuItem } from "./ui/menu";
import { BarTitle } from "./mobile/bar-title";
import { TOPBAR_MORE_ID } from "./mobile/phone-actions";
import { openDrawer } from "./sidebar";
import { t } from "@/lib/i18n";

const noSubscribe = () => () => {};
// Unknown on the server, so the hint renders only after hydration.
const shortcut = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K");

/** True once the page has scrolled, to show the bar's bottom border. */
function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 4);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  return scrolled;
}

/**
 * Sticky bar above every page: breadcrumbs, search, create and the timer.
 * The admin console uses it bare (`tools={false}`): no search or create, and a
 * menu button on phones, where it has no tab bar.
 */
export function TopBar({ timer, bell, tools = true }: { timer?: ReactNode; bell?: ReactNode; tools?: boolean }) {
  const router = useRouter();
  const scrolled = useScrolled();
  const hint = useSyncExternalStore(noSubscribe, shortcut, () => null);

  return (
    <header
      className={`sticky top-0 z-20 flex h-(--topbar-h) shrink-0 items-center gap-1 border-b pt-[env(safe-area-inset-top)] pr-[max(0.5rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] backdrop-blur-xl backdrop-saturate-150 transition-colors sm:gap-2 sm:px-4 lg:px-6 max-md:pl-[max(0.75rem,env(safe-area-inset-left))] ${
        scrolled ? "border-line bg-paper/80" : "border-transparent bg-paper/85 max-md:bg-paper"
      }`}
    >
      {!tools && (
        <button type="button" onClick={() => openDrawer()} aria-label={t("nav.openMenu")} className="icon-btn md:hidden">
          <MenuIcon size={21} aria-hidden />
        </button>
      )}
      {/* Phones have no sidebar, so the companion face lives here. */}
      {tools && (
        <span className="mr-1 md:hidden">
          <BuddyBed variant="phone" />
        </span>
      )}
      <Suspense fallback={null}>
        <BarTitle />
      </Suspense>
      <nav aria-label={t("nav.breadcrumb")} className="min-w-0 flex-1">
        <Suspense fallback={<BreadcrumbsSkeleton />}>
          <PageCrumbs />
        </Suspense>
      </nav>

      {tools && (
        <>
      <button
        type="button"
        onClick={() => openPalette()}
        aria-keyshortcuts="Control+K Meta+K"
        data-tour="topbar-search"
        className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface pr-1.5 pl-3 text-[14px] text-muted transition-colors hover:border-line-strong hover:text-ink max-sm:hidden lg:w-64"
      >
        <Search size={15} aria-hidden />
        <span className="flex-1 text-left whitespace-nowrap">{t("nav.searchOrCreate")}</span>
        {hint && <kbd className="rounded border border-line bg-paper px-1.5 text-[11px] font-medium whitespace-nowrap text-muted">{hint}</kbd>}
      </button>
      <button type="button" onClick={() => openPalette()} aria-label={t("nav.searchOrCreate")} data-tour="topbar-search" className="icon-btn sm:hidden">
        <Search size={21} aria-hidden />
      </button>
        </>
      )}

      {bell}
      {timer}
      {/* Phones: a page's actions open from ⋯ here (components/mobile/phone-actions.tsx). */}
      <span id={TOPBAR_MORE_ID} className="contents md:hidden" />

      {tools && (
      <span data-tour="topbar-new" className="flex max-md:hidden">
      <Menu
        label={t("nav.new")}
        showTitle={false}
        width="w-56"
        // Phones create from the tab bar's +, so the bar keeps just search and alerts there.
        triggerClassName="btn btn-primary h-9 min-h-9 px-3 max-md:hidden"
        trigger={
          <>
            <Plus size={16} aria-hidden />
            <span className="max-sm:sr-only">{t("nav.new")}</span>
          </>
        }
      >
        <MenuItem onSelect={() => router.push("/leads/new")}>
          <UserPlus size={15} aria-hidden /> {t("nav.newLead")}
        </MenuItem>
        <MenuItem onSelect={() => router.push("/projects?new=1")}>
          <FolderKanban size={15} aria-hidden /> {t("nav.newProject")}
        </MenuItem>
        <MenuItem onSelect={() => openPalette("task")}>
          <ListPlus size={15} aria-hidden /> {t("nav.newTask")}
        </MenuItem>
        <MenuItem onSelect={() => openPalette("idea")}>
          <Lightbulb size={15} aria-hidden /> {t("nav.newIdea")}
        </MenuItem>
        <MenuItem onSelect={() => openPalette("timer")}>
          <Play size={15} aria-hidden /> {t("nav.startTimer")}
        </MenuItem>
      </Menu>
      </span>
      )}
    </header>
  );
}
