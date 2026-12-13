import type { MessageKey } from "@/lib/i18n";

export type NavIcon =
  | "home" | "today" | "myWork" | "inbox" | "projects" | "clients" | "pipeline" | "vault" | "money" | "documents" | "content" | "meetings" | "plan" | "focus"
  | "overview" | "users" | "workspaces" | "waitlist" | "subscriptions" | "revenue" | "log" | "settings" | "back"
  | "admins" | "invites" | "offers" | "promos" | "referrals" | "commissions" | "payments" | "funnel" | "campaigns";

/** Solo and Pro are a personal workspace; Team is a team workspace. The nav follows. */
export type WorkspaceKind = "personal" | "team";

/**
 * The app's navigation, in one place (P3.9). The sidebar, the phone's More page,
 * its tabs, the command palette and the breadcrumbs all read from here, so they
 * can't disagree. Flat: no item has children.
 */
export type NavItem = {
  href: string;
  label: MessageKey;
  /** A name from components/nav-icons.tsx, so this file stays plain data (tests, server props). */
  icon: NavIcon;
  /** Only in one kind of workspace: assignments and the Inbox are for teams. */
  only?: WorkspaceKind;
  /** Owners and admins only (P3.3): money and the vault. */
  money?: boolean;
  /** Other routes that count as being on this item. */
  also?: string[];
  /** Highlighted only on its own URL, not below it. */
  exact?: boolean;
};

export type NavGroup = {
  id: "work" | "sell" | "business" | "studio" | "admin-home" | "admin-settings";
  /** Shown above the group. */
  label?: MessageKey;
  items: NavItem[];
};

/**
 * Every item of the app, in order (the layout Ali's own AliOS uses): Work with
 * Today, Plan and Focus together; Sell for leads, clients and their documents;
 * Business for money; Studio for content. navFor() picks what one workspace shows.
 */
export const APP_GROUPS: NavGroup[] = [
  {
    id: "work",
    label: "nav.groups.work",
    items: [
      { href: "/", label: "nav.home", icon: "home" },
      { href: "/today", label: "nav.today", icon: "today", only: "personal" },
      // In a team, Today is a view of My work, next to what others gave you.
      { href: "/my-work", label: "nav.myWork", icon: "myWork", only: "team", also: ["/today"] },
      { href: "/inbox", label: "nav.inbox", icon: "inbox", only: "team" },
      { href: "/plan", label: "nav.plan", icon: "plan" },
      { href: "/focus", label: "nav.focus", icon: "focus" },
      { href: "/projects", label: "nav.projects", icon: "projects" },
      { href: "/meetings", label: "nav.meetings", icon: "meetings" },
    ],
  },
  {
    id: "sell",
    label: "nav.groups.sell",
    items: [
      { href: "/pipeline", label: "nav.pipeline", icon: "pipeline", also: ["/leads"] },
      { href: "/clients", label: "nav.clients", icon: "clients" },
      { href: "/documents", label: "nav.documents", icon: "documents" },
    ],
  },
  {
    id: "business",
    label: "nav.groups.business",
    items: [
      { href: "/money", label: "nav.money", icon: "money", money: true },
      { href: "/vault", label: "nav.vault", icon: "vault", money: true },
    ],
  },
  { id: "studio", label: "nav.groups.studio", items: [{ href: "/content", label: "nav.content", icon: "content" }] },
];

export type NavContext = { kind: WorkspaceKind; canSeeMoney: boolean };

/** What one workspace shows: its kind's items, money only for owners and admins, empty groups dropped. */
export function navFor({ kind, canSeeMoney }: NavContext): NavGroup[] {
  return APP_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => (!i.only || i.only === kind) && (canSeeMoney || !i.money)) })).filter((g) => g.items.length > 0);
}

/** A person's own sidebar (lib/db/schema.ts SidebarPrefs): hrefs they hid, and their order per group. */
export type SidebarPrefs = { hidden?: string[]; order?: Record<string, string[]> };

/** Pages nobody can hide: Home is where the app starts. Settings lives in the footer, not in these groups. */
export const LOCKED_ITEMS: readonly string[] = ["/"];

/**
 * Applies a person's sidebar prefs on top of navFor(): their order within each
 * group, then without what they hid; a group left empty disappears. It only
 * removes and reorders what navFor already allows, so prefs can never reveal a
 * page (money for members, team pages in a personal workspace). Unknown hrefs
 * are ignored, and pages added later show up at the end of their group.
 * The sidebar, More and the tabs use it; the command palette and breadcrumbs
 * don't, so a hidden page is still one search away.
 */
export function applySidebarPrefs(groups: NavGroup[], prefs: SidebarPrefs | null | undefined): NavGroup[] {
  if (!prefs) return groups;
  const hidden = new Set((prefs.hidden ?? []).filter((h) => !LOCKED_ITEMS.includes(h)));
  return groups
    .map((g) => {
      const order = prefs.order?.[g.id] ?? [];
      const rank = (href: string) => {
        const at = order.indexOf(href);
        return at === -1 ? Number.MAX_SAFE_INTEGER : at;
      };
      // Stable: items they never placed keep their default order, after the placed ones.
      const sorted = g.items.map((item, i) => ({ item, i })).sort((a, b) => rank(a.item.href) - rank(b.item.href) || a.i - b.i);
      return { ...g, items: sorted.map((s) => s.item).filter((i) => !hidden.has(i.href)) };
    })
    .filter((g) => g.items.length > 0);
}

/**
 * What a person may store as sidebar prefs: only hrefs and groups the app
 * knows, Home never hidden, no duplicates. Anything else is dropped, so a
 * forged save can't grow the row or break the nav.
 */
export function cleanSidebarPrefs(input: unknown): SidebarPrefs {
  const known = new Set(APP_GROUPS.flatMap((g) => g.items.map((i) => i.href)));
  const raw = (input && typeof input === "object" ? input : {}) as { hidden?: unknown; order?: unknown };
  const hrefs = (v: unknown) => [...new Set(Array.isArray(v) ? v.filter((h): h is string => typeof h === "string" && known.has(h)) : [])];
  const hidden = hrefs(raw.hidden).filter((h) => !LOCKED_ITEMS.includes(h));
  const order: Record<string, string[]> = {};
  if (raw.order && typeof raw.order === "object") {
    for (const g of APP_GROUPS) {
      const inGroup = new Set(g.items.map((i) => i.href));
      const list = hrefs((raw.order as Record<string, unknown>)[g.id]).filter((h) => inGroup.has(h));
      if (list.length) order[g.id] = list;
    }
  }
  return { ...(hidden.length ? { hidden } : {}), ...(Object.keys(order).length ? { order } : {}) };
}

/**
 * The founder's admin console (2026-12-07): five hubs, each a page whose
 * related screens are tabs (AdminTabs, docs/admin-console.md §2). Pages keep
 * their own URLs; a hub's item is highlighted on any of its tabs and records.
 * Settings sits apart, below.
 */
export type AdminHub = { id: "customers" | "invites" | "money" | "growth" | "settings"; tabs: { href: string; label: MessageKey }[] };

export const ADMIN_HUBS: AdminHub[] = [
  {
    id: "customers",
    tabs: [
      { href: "/admin/users", label: "admin.tabs.people" },
      { href: "/admin/workspaces", label: "admin.tabs.teams" },
      { href: "/admin/subscriptions", label: "admin.tabs.subscriptions" },
      { href: "/admin/feedback", label: "admin.tabs.feedback" },
    ],
  },
  {
    id: "invites",
    tabs: [
      { href: "/admin/invites", label: "admin.tabs.sent" },
      { href: "/admin/waitlist", label: "admin.tabs.waitlist" },
    ],
  },
  {
    id: "money",
    tabs: [
      { href: "/admin/payments", label: "admin.tabs.payments" },
      { href: "/admin/revenue", label: "admin.tabs.revenue" },
      { href: "/admin/commissions", label: "admin.tabs.partners" },
    ],
  },
  {
    id: "growth",
    tabs: [
      { href: "/admin/offers", label: "admin.tabs.offers" },
      { href: "/admin/promos", label: "admin.tabs.promos" },
      { href: "/admin/campaigns", label: "admin.tabs.links" },
      { href: "/admin/referrals", label: "admin.tabs.referrals" },
      { href: "/admin/funnel", label: "admin.tabs.insights" },
    ],
  },
  {
    id: "settings",
    tabs: [
      { href: "/admin/admins", label: "admin.tabs.admins" },
      { href: "/admin/log", label: "admin.tabs.log" },
    ],
  },
];

/** The hub a page is a tab of, with that tab; null on the overview and on a record's page. */
export function adminHubFor(pathname: string): { hub: AdminHub; tab: AdminHub["tabs"][number] } | null {
  for (const hub of ADMIN_HUBS) for (const tab of hub.tabs) if (tab.href === pathname) return { hub, tab };
  return null;
}

const hubItem = (id: AdminHub["id"], label: MessageKey, icon: NavIcon): NavItem => {
  const [first, ...rest] = ADMIN_HUBS.find((h) => h.id === id)!.tabs.map((x) => x.href);
  return { href: first, label, icon, also: rest };
};

export const ADMIN_NAV: NavGroup[] = [
  {
    id: "admin-home",
    items: [
      { href: "/admin", label: "admin.nav.overview", icon: "overview", exact: true },
      hubItem("customers", "admin.nav.customers", "users"),
      hubItem("invites", "admin.nav.invites", "invites"),
      hubItem("money", "admin.nav.money", "payments"),
      hubItem("growth", "admin.nav.growth", "funnel"),
    ],
  },
  { id: "admin-settings", items: [hubItem("settings", "admin.nav.settings", "settings")] },
];

/** The phone's bottom tabs for a kind of workspace; everything else opens from More. */
export function tabsFor(kind: WorkspaceKind): string[] {
  return kind === "team" ? ["/", "/my-work", "/inbox", "/more"] : ["/", "/today", "/pipeline", "/more"];
}

/** Every page that is a tab in some workspace (no back link on phones there). */
export const TAB_ROOTS: readonly string[] = [...new Set([...tabsFor("personal"), ...tabsFor("team")])];

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/** The URL alone decides the highlight: a lead is always Pipeline, Today is My work in a team. */
export function isActive(pathname: string, href: string, also: string[] = alsoFor(href)) {
  if (href === "/" || href === "/admin") return pathname === href;
  return [href, ...also].some((base) => under(pathname, base));
}

function alsoFor(href: string): string[] {
  for (const item of allItems(APP_GROUPS)) if (item.href === href) return item.also ?? [];
  return [];
}

/** Every item, in nav order. */
export function allItems(groups: NavGroup[]): NavItem[] {
  return groups.flatMap((g) => g.items);
}
