import { hubFor } from "./settings-sections";
import { adminHubFor, ADMIN_NAV, allItems, APP_GROUPS } from "./nav";
import { t } from "./i18n";

// Breadcrumbs from the URL alone: section names are known up front; record
// titles (a deal, an invoice…) are looked up by /api/crumbs.

/** `phone: false`: never the phone's back link (a settings hub, whose tabs are on the page). */
export type Crumb = { label: string; href: string; phone?: false };

// Every nav item's name (lib/nav.ts), plus the pages that aren't in the nav.
export const SECTIONS: Record<string, string> = {
  ...Object.fromEntries(allItems(APP_GROUPS).map((i) => [i.href.slice(1), t(i.label)])),
  today: t("nav.today"),
  settings: t("nav.settings"),
  more: t("nav.more"),
};

export const section = (key: string): Crumb => ({ label: SECTIONS[key], href: `/${key}` });
export const templatesCrumb: Crumb = { label: "Templates", href: "/documents?tab=templates" };

/** The trail that needs no database: complete for most pages, a first part for the rest. */
export function staticTrail(pathname: string): { trail: Crumb[]; needsLookup: boolean } {
  const [head, a, b] = pathname.split("/").filter(Boolean);
  if (!head) return { trail: [{ label: t("nav.home"), href: "/" }], needsLookup: false };

  // The admin console: its overview, then the section. A record's page stays under its section.
  if (head === "admin") {
    const root: Crumb = { label: t("admin.nav.label"), href: "/admin" };
    // Admin console › hub (Customers) › its tab (Teams), on a tab and on a record under it.
    const at = a ? adminHubFor(`/admin/${a}`) : null;
    const item = at ? allItems(ADMIN_NAV).find((x) => x.href === at.hub.tabs[0].href) : undefined;
    if (!at || !item) return { trail: [root], needsLookup: false };
    // On phones the tab goes back to the console: the hub's tabs are on the page.
    return { trail: [root, { label: t(item.label), href: item.href, phone: false }, { label: t(at.tab.label), href: at.tab.href }], needsLookup: false };
  }

  if (head === "leads") {
    if (!a || a === "new") return { trail: [section("pipeline"), { label: "New lead", href: "/leads/new" }], needsLookup: false };
    return { trail: [section("pipeline")], needsLookup: true };
  }
  if (head === "money" && a === "invoices" && b) return { trail: [section("money")], needsLookup: true };
  if (head === "projects" && a && a !== "new") return { trail: [section("projects")], needsLookup: true };
  if (head === "clients" && a) return { trail: [section("clients")], needsLookup: true };
  if (head === "content" && a) {
    if (a === "import") return { trail: [section("content"), { label: "Import", href: "/content/import" }], needsLookup: false };
    return { trail: [section("content")], needsLookup: true };
  }
  if (head === "documents" && a === "templates" && b) {
    if (b === "new") return { trail: [section("documents"), templatesCrumb, { label: "New template", href: "/documents/templates/new" }], needsLookup: false };
    return { trail: [section("documents"), templatesCrumb], needsLookup: true };
  }
  if (head === "settings" && a) {
    // Settings → its hub → the page (2026-12-06). On phones the page goes back to Settings:
    // the hub's tabs are on the page, and its link can be the page itself.
    const at = hubFor(b ? `/settings/${a}/${b}` : `/settings/${a}`);
    return {
      trail: at
        ? [
            section("settings"),
            { label: at.hub.label, href: (at.hub.items.find((i) => !i.teamOnly && !i.earnerOnly) ?? at.tab).href, phone: false },
            { label: at.tab.label, href: at.tab.href },
          ]
        : [section("settings")],
      needsLookup: false,
    };
  }
  return { trail: SECTIONS[head] ? [section(head)] : [], needsLookup: false };
}
