import { t } from "@/lib/i18n";

/** Icons by name, drawn by components/settings-icons.tsx (this file stays free of React, so it's testable). */
export type SettingsIcon = "building" | "receipt" | "storage" | "users" | "layers" | "card" | "sparkles" | "history" | "sliders" | "columns" | "fields" | "workflow" | "tags" | "plug" | "bot" | "calendar" | "user" | "shield" | "palette" | "target" | "database" | "gift" | "coins";

export type SettingsSection = { href: string; label: string; icon: SettingsIcon; blurb: string; /** Shorter name for the side menu. */ short?: string; /** Only in a team workspace (Members). */ teamOnly?: boolean; /** Only for someone who owns a promo code or campaign link, or has earned (Commissions). */ earnerOnly?: boolean };

/**
 * Settings in seven hubs (2026-12-06, was three groups, P3.9). A hub gathers
 * a few pages, shown as its tabs; the pages keep their own URLs, so every link
 * still works. The side menu and the index list hubs; the palette and the
 * breadcrumbs use the pages (tabs). Order: the workspace and its people, its
 * plan, how it's set up, what it connects to, then what's yours alone.
 */
export type SettingsHub = { id: string; label: string; icon: SettingsIcon; blurb: string; items: SettingsSection[]; /** Only where the service sells plans (lib/edition.ts): Plan and Earn. */ hostedOnly?: boolean };

export const SETTINGS_HUBS: SettingsHub[] = [
  {
    id: "workspace",
    label: t("settingsNav.hubs.workspace"),
    icon: "building",
    blurb: t("settingsNav.hubs.workspaceBlurb"),
    items: [
      { href: "/settings/profile", label: t("settingsNav.profile"), short: t("settingsNav.profileShort"), icon: "building", blurb: t("settingsNav.profileBlurb") },
      { href: "/settings/invoicing", label: t("settingsNav.invoicing"), icon: "receipt", blurb: t("settingsNav.invoicingBlurb") },
      { href: "/settings/storage", label: t("settingsNav.storage"), icon: "storage", blurb: t("settingsNav.storageBlurb") },
    ],
  },
  {
    id: "team",
    label: t("settingsNav.hubs.team"),
    icon: "users",
    blurb: t("settingsNav.hubs.teamBlurb"),
    items: [
      { href: "/settings/members", label: t("settingsNav.members"), icon: "users", blurb: t("settingsNav.membersBlurb"), teamOnly: true },
      { href: "/settings/workspaces", label: t("settingsNav.workspaces"), icon: "layers", blurb: t("settingsNav.workspacesBlurb") },
    ],
  },
  {
    id: "plan",
    hostedOnly: true,
    label: t("settingsNav.hubs.plan"),
    icon: "card",
    blurb: t("settingsNav.hubs.planBlurb"),
    items: [
      { href: "/settings/plan", label: t("settingsNav.planOverview"), icon: "card", blurb: t("settingsNav.planBlurb") },
      { href: "/settings/plan/plans", label: t("settingsNav.planPlans"), icon: "sparkles", blurb: t("settingsNav.planPlansBlurb") },
      { href: "/settings/plan/history", label: t("settingsNav.planHistory"), icon: "history", blurb: t("settingsNav.planHistoryBlurb") },
    ],
  },
  {
    id: "customize",
    label: t("settingsNav.hubs.customize"),
    icon: "sliders",
    blurb: t("settingsNav.hubs.customizeBlurb"),
    items: [
      { href: "/settings/pipeline", label: t("settingsNav.pipeline"), icon: "columns", blurb: t("settingsNav.pipelineBlurb") },
      { href: "/settings/fields", label: t("settingsNav.fields"), short: t("settingsNav.fieldsShort"), icon: "fields", blurb: t("settingsNav.fieldsBlurb") },
      { href: "/settings/processes", label: t("settingsNav.processes"), icon: "workflow", blurb: t("settingsNav.processesBlurb") },
      { href: "/settings/work-types", label: t("settingsNav.workTypes"), icon: "tags", blurb: t("settingsNav.workTypesBlurb") },
    ],
  },
  {
    id: "connections",
    label: t("settingsNav.hubs.connections"),
    icon: "plug",
    blurb: t("settingsNav.hubs.connectionsBlurb"),
    items: [
      { href: "/settings/claude", label: t("settingsNav.ai"), short: t("settingsNav.aiShort"), icon: "bot", blurb: t("settingsNav.aiBlurb") },
      { href: "/settings/calendar", label: t("settingsNav.calendar"), short: t("settingsNav.calendarShort"), icon: "calendar", blurb: t("settingsNav.calendarBlurb") },
    ],
  },
  {
    id: "you",
    label: t("settingsNav.hubs.you"),
    icon: "user",
    blurb: t("settingsNav.hubs.youBlurb"),
    items: [
      { href: "/settings/account", label: t("settingsNav.account"), icon: "user", blurb: t("settingsNav.accountBlurb") },
      { href: "/settings/security", label: t("settingsNav.security"), icon: "shield", blurb: t("settingsNav.securityBlurb") },
      { href: "/settings/appearance", label: t("settingsNav.appearance"), icon: "palette", blurb: t("settingsNav.appearanceBlurb") },
      { href: "/settings/focus", label: t("settingsNav.focus"), icon: "target", blurb: t("settingsNav.focusBlurb") },
      { href: "/settings/data", label: t("settingsNav.data"), icon: "database", blurb: t("settingsNav.dataBlurb") },
    ],
  },
  {
    id: "earn",
    hostedOnly: true,
    label: t("settingsNav.hubs.earn"),
    icon: "gift",
    blurb: t("settingsNav.hubs.earnBlurb"),
    items: [
      { href: "/settings/referrals", label: t("settingsNav.referrals"), icon: "gift", blurb: t("settingsNav.referralsBlurb") },
      { href: "/settings/commissions", label: t("settingsNav.commissions"), icon: "coins", blurb: t("settingsNav.commissionsBlurb"), earnerOnly: true },
    ],
  },
];

/** Every settings page (a hub's tab). */
export const SETTINGS_SECTIONS = SETTINGS_HUBS.flatMap((g) => g.items);

/** The hubs a kind of workspace shows, each with the tabs it can open: a personal workspace has no Members; Commissions only for earners; Plan and Earn only when hosted. Empty hubs are left out. */
export function settingsGroupsFor(kind: "personal" | "team", earner = false, hosted = true): SettingsHub[] {
  return SETTINGS_HUBS.filter((g) => hosted || !g.hostedOnly).map((g) => ({ ...g, items: g.items.filter((i) => (kind === "team" || !i.teamOnly) && (earner || !i.earnerOnly)) })).filter((g) => g.items.length > 0);
}

/** The hub and tab a settings path is on (the closest tab for a deeper path), or null for the index. */
export function hubFor(pathname: string): { hub: SettingsHub; tab: SettingsSection } | null {
  let best: { hub: SettingsHub; tab: SettingsSection } | null = null;
  for (const hub of SETTINGS_HUBS) {
    for (const tab of hub.items) {
      if (pathname === tab.href) return { hub, tab };
      if (pathname.startsWith(`${tab.href}/`) && (!best || tab.href.length > best.tab.href.length)) best = { hub, tab };
    }
  }
  return best;
}

/** Short live status shown next to a section, like "2 tokens" or "Connected". */
export type SettingsStatus = Partial<Record<string, { text: string; tone: "good" | "muted" | "due" }>>;

/** The live status a hub's header card shows: the page it's on, not another tab's. */
export function headerStatus(status: SettingsStatus, tabHref: string) {
  return status[tabHref];
}
