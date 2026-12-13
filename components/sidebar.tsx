"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Lock, PanelLeftClose, PanelLeftOpen, Pencil, X } from "lucide-react";
import { NAV_ICONS } from "./nav-icons";
import { BrandMark } from "./brand";
import { RailTooltips } from "./ui/tooltip";
import { setSidebarMode, toggleSidebar, useSidebarMode } from "@/lib/hooks/use-sidebar";
import { t } from "@/lib/i18n";
import { ADMIN_NAV, applySidebarPrefs, isActive, navFor, type NavGroup, type NavItem, type SidebarPrefs, type WorkspaceKind } from "@/lib/nav";
import { CUSTOMIZE_EVENT, SidebarCustomize, customizeSidebar } from "./sidebar-customize";
import { closedWhenLocked } from "@/lib/locked-paths";
import { BuddyBed } from "./buddy/buddy-bed";
import { tourSpot } from "@/lib/tour";

export { isActive };
export type { NavItem };

const NAV_ID = "main-nav";
const DRAWER_EVENT = "alios:drawer";

/** Opens the mobile navigation drawer (the top bar's menu button). */
export function openDrawer() {
  window.dispatchEvent(new Event(DRAWER_EVENT));
}

type Props = {
  pathname: string;
  /** Owners and admins see Money and the Vault. */
  canSeeMoney?: boolean;
  /** The workspace switcher, at the top. */
  switcher: ReactNode;
  /** The pinned footer, usually the profile menu. */
  profile: ReactNode;
  badges: Partial<Record<string, ReactNode>>;
  /** Which nav: the app's, or the admin console's (P7.5). */
  area?: "app" | "admin";
  /** The app's nav follows the workspace: assignments and the Inbox are for teams. */
  workspaceKind?: WorkspaceKind;
  /** A link above the profile menu (the admin console's "Back to the app"). Settings live in the profile menu. */
  footerLink?: { href: string; label: string };
  /** The workspace is locked (P5.8): pages that won't open show as locked. */
  locked?: boolean;
  /** The person's own sidebar: what they hid and their order (Customize sidebar). */
  prefs?: SidebarPrefs;
};

export function Sidebar(props: Omit<Props, "pathname">) {
  const pathname = usePathname();
  return <SidebarFrame pathname={pathname} {...props} />;
}

function NavLink({
  item,
  pathname,
  badges,
  collapsible,
  label: labelText,
  closed = false,
}: {
  item: NavItem;
  pathname: string;
  badges: Props["badges"];
  collapsible: boolean;
  label?: string;
  closed?: boolean;
}) {
  const active = item.exact ? pathname === item.href : isActive(pathname, item.href, item.also ?? []);
  const label = labelText ?? t(item.label);
  const Icon = NAV_ICONS[item.icon];
  // Locked: still listed, so the work is visibly kept, but not a link that only bounces to Plan (PQA.F17).
  if (closed) {
    return (
      <span
        aria-disabled="true"
        data-tour={tourSpot(item.href)}
        data-tip={collapsible ? `${label} · ${t("nav.locked")}` : undefined}
        title={t("nav.locked")}
        className="relative flex min-h-10 cursor-not-allowed items-center gap-3 rounded-lg px-3 text-[14px] font-medium text-frame-ink/45 rail:justify-center rail:px-0"
      >
        <Icon size={18} strokeWidth={2} aria-hidden className="shrink-0" />
        <span className="flex-1 truncate rail:sr-only">{label}</span>
        <Lock size={13} aria-hidden className="shrink-0 rail:hidden" />
        <span className="sr-only">{t("nav.locked")}</span>
      </span>
    );
  }
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      data-tour={tourSpot(item.href)}
      data-tip={collapsible ? label : undefined}
      className={`group/nav relative flex min-h-10 items-center gap-3 rounded-lg px-3 text-[14px] font-medium transition-colors duration-150 rail:justify-center rail:px-0 ${
        active ? "bg-white text-frame shadow-sm" : "text-frame-ink/90 hover:bg-white/12 hover:text-frame-ink"
      }`}
    >
      {/* The workspace's colour marks where you are: the active item's icon, nothing else. */}
      <Icon size={18} strokeWidth={2} aria-hidden className={`shrink-0 ${active ? "text-(--ws-accent)" : ""}`} />
      <span className="flex-1 truncate rail:sr-only">{label}</span>
      {badges[item.href]}
    </Link>
  );
}

/** Hook-free render, also used as the prerendered fallback before the path is known. */
export function SidebarFrame({ pathname, switcher, profile, badges, canSeeMoney = true, area = "app", workspaceKind = "personal", footerLink, locked = false, prefs: savedPrefs }: Props) {
  const admin = area === "admin";
  const all = admin ? ADMIN_NAV : navFor({ kind: workspaceKind, canSeeMoney });
  // Shown at once while editing and after saving; the server's copy wins again on the next render.
  const [prefs, setPrefs] = useState<SidebarPrefs>(savedPrefs ?? {});
  const [editing, setEditing] = useState(false);
  useEffect(() => setPrefs(savedPrefs ?? {}), [savedPrefs]);
  const groups = admin ? all : applySidebarPrefs(all, prefs);
  const drawer = useRef<HTMLDialogElement>(null);
  const aside = useRef<HTMLElement>(null);
  const mode = useSidebarMode();
  const rail = mode === "rail";

  // Close the mobile drawer after navigating.
  useEffect(() => {
    drawer.current?.close();
  }, [pathname]);

  // The top bar's menu button, and Ctrl/⌘+B to collapse or expand.
  useEffect(() => {
    const onOpen = () => drawer.current?.showModal();
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "b" || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable=true]");
      if (typing) return;
      e.preventDefault();
      toggleSidebar();
    };
    // Customize sidebar: the panel opens, and a collapsed rail expands so the preview reads.
    const onCustomize = () => {
      if (admin) return;
      drawer.current?.close();
      setEditing(true);
      setSidebarMode("expanded", { persist: false });
    };
    window.addEventListener(DRAWER_EVENT, onOpen);
    window.addEventListener("keydown", onKey);
    window.addEventListener(CUSTOMIZE_EVENT, onCustomize);
    return () => {
      window.removeEventListener(DRAWER_EVENT, onOpen);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(CUSTOMIZE_EVENT, onCustomize);
    };
  }, [admin]);

  const nav = (collapsible: boolean) => (
    <nav id={collapsible ? NAV_ID : undefined} aria-label={admin ? t("admin.nav.label") : t("nav.main")} className="group/nav space-y-4">
      {groups.map((g, i) => (
        // Customize sits by the first heading: it edits this list, it isn't a page in it.
        <Group key={g.id} group={g} pathname={pathname} badges={badges} collapsible={collapsible} locked={locked && !admin} edit={!admin && i === groups.findIndex((x) => x.label)} />
      ))}
    </nav>
  );

  const settings = (collapsible: boolean) =>
    footerLink ? (
      <NavLink item={{ href: footerLink.href, label: "nav.settings", icon: "back", exact: true }} label={footerLink.label} pathname={pathname} badges={{}} collapsible={collapsible} />
    ) : null;

  // Oli lives in the app only: the admin console mounts no buddy, so its dock would stay empty.
  const bed = admin ? null : <BuddyBed />;

  return (
    <>
      {/* Desktop: header and footer stay put, only the nav scrolls. */}
      <aside ref={aside} data-collapsible className={`sticky top-0 z-30 hidden h-dvh flex-col text-frame-ink md:flex ${admin ? "bg-frame-admin" : "bg-frame"}`}>
        <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-4 pb-1 rail:flex-col rail:px-2">
          <Link href={admin ? "/admin" : "/"} aria-label={t("nav.brandHome")} data-tip={t("nav.home")} className="flex min-h-10 items-center gap-2 rounded-lg px-3 text-frame-ink rail:px-0">
            <BrandMark />
            {admin && <AdminTag />}
          </Link>
          <button
            type="button"
            onClick={toggleSidebar}
            aria-controls={NAV_ID}
            aria-expanded={!rail}
            aria-label={rail ? t("nav.expand") : t("nav.collapse")}
            aria-keyshortcuts="Control+B Meta+B"
            data-tip={t("nav.expand")}
            className="icon-btn size-10 text-frame-muted hover:bg-white/12 hover:text-frame-ink"
          >
            <PanelLeftClose size={18} aria-hidden className="rail:hidden" />
            <PanelLeftOpen size={18} aria-hidden className="hidden rail:block" />
          </button>
        </div>
        <div className="shrink-0 px-3 pb-3 rail:px-2">{switcher}</div>
        <div className="frame-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3 rail:px-3">{nav(true)}</div>
        <div className="shrink-0 space-y-1 border-t border-white/12 px-3 py-2.5 rail:px-2">
          {settings(true)}
          {profile}
        </div>
        {bed}
        <RailTooltips root={aside} />
      </aside>

      {/* Mobile: the same navigation in a drawer, always expanded. */}
      <dialog
        ref={drawer}
        aria-label={t("nav.menu")}
        onClick={(e) => {
          if (e.target === drawer.current) drawer.current?.close();
        }}
        className={`drawer m-0 h-dvh max-h-none w-[min(300px,86vw)] overflow-visible p-0 text-frame-ink md:hidden ${admin ? "bg-frame-admin" : "bg-frame"}`}
      >
        <div className="flex h-full flex-col">
          <div className="flex shrink-0 items-center justify-between py-3 pr-3 pl-6 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <span className="flex items-center gap-2">
              <BrandMark />
              {admin && <AdminTag />}
            </span>
            <button type="button" onClick={() => drawer.current?.close()} aria-label={t("nav.closeMenu")} className="icon-btn text-frame-ink hover:bg-white/12 hover:text-frame-ink">
              <X size={20} aria-hidden />
            </button>
          </div>
          <div className="shrink-0 px-3 pb-3">{switcher}</div>
          <div className="frame-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3">{nav(false)}</div>
          <div className="shrink-0 space-y-1 border-t border-white/12 px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
            {settings(false)}
            {profile}
          </div>
          
        </div>
      </dialog>

      {/* Customize sidebar: its own panel; the sidebar above is the live preview. */}
      {!admin && (
        <SidebarCustomize open={editing} groups={all} saved={savedPrefs ?? {}} prefs={prefs} onChange={setPrefs} onClose={() => setEditing(false)} />
      )}
    </>
  );
}

/** A count for a nav item: a bubble, or a dot on the icon rail. Hidden at zero. */
export function NavBadge({ count, tone = "plain", unread = false }: { count: number; tone?: "plain" | "alert"; unread?: boolean }) {
  if (!count) return null;
  const alert = tone === "alert";
  return (
    <>
      <span
        aria-hidden
        className={`num min-w-5 rounded-full px-1.5 text-center text-[12px] leading-5 font-semibold rail:hidden ${
          alert ? "bg-attention text-on-attention" : "bg-white/20 text-frame-ink group-aria-[current=page]/nav:bg-frame group-aria-[current=page]/nav:text-white"
        }`}
      >
        {count > 99 ? "99+" : count}
      </span>
      <span
        aria-hidden
        className={`absolute top-1.5 right-3.5 hidden size-2 rounded-full ring-2 ring-frame rail:block ${alert ? "bg-attention" : "bg-white group-aria-[current=page]/nav:bg-(--ws-accent) group-aria-[current=page]/nav:ring-white"}`}
      />
      <span className="sr-only">{unread ? t("nav.unread", { count }) : t("nav.needAttention", { count })}</span>
    </>
  );
}

/** One group of the nav: its heading, then its items. On the icon rail a thin rule stands in for the heading. */
function Group({
  group,
  pathname,
  badges,
  collapsible,
  locked,
  edit,
}: {
  group: NavGroup;
  pathname: string;
  badges: Props["badges"];
  collapsible: boolean;
  locked: boolean;
  edit: boolean;
}) {
  return (
    <div>
      {group.label && (
        <>
          <div className="mb-1 flex items-center justify-between gap-2 pr-1 pl-3 rail:hidden">
            <p className="text-[11.5px] font-semibold tracking-[0.06em] text-frame-muted/80 uppercase">{t(group.label)}</p>
            {edit && (
              // Shows when the pointer is over the sidebar or it has keyboard focus; always on touch screens.
              <button
                type="button"
                onClick={customizeSidebar}
                aria-label={t("sidebarPrefs.customize")}
                title={t("sidebarPrefs.customize")}
                className="icon-btn -my-1.5 size-7 text-frame-muted opacity-0 transition-opacity group-hover/nav:opacity-100 group-focus-within/nav:opacity-100 hover:bg-white/12 hover:text-frame-ink pointer-coarse:opacity-100"
              >
                <Pencil size={14} aria-hidden />
              </button>
            )}
          </div>
          <hr aria-hidden className="mx-2 mb-2 hidden border-white/15 rail:block" />
        </>
      )}
      <ul className="space-y-0.5">
        {group.items.map((item) => (
          <li key={item.href}>
            <NavLink item={item} pathname={pathname} badges={badges} collapsible={collapsible} closed={closedWhenLocked(item.href, locked)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Marks the admin console, next to the brand. */
function AdminTag() {
  return <span className="rounded-md bg-attention px-1.5 py-0.5 text-[11px] font-bold tracking-[0.04em] text-on-attention uppercase rail:hidden">{t("admin.tag")}</span>;
}
