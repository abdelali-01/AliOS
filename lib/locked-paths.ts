// What a locked workspace (P5.8) can still open. No server imports: the proxy
// check (lib/lockout.ts) and the menus (sidebar, phone tabs, More, settings)
// read the same list, so a menu never offers a page that sends you back to Plan.

/**
 * Open while locked, with everything under them: paying (Plan), exporting
 * (Data and its download), your own account, the workspaces list to switch,
 * create or leave, Members, so a team can shrink before renewing (PQA.F16), and
 * Commissions: what you are owed as an earner is yours, not the workspace's.
 * The admin console too: it shows no workspace's records, and a platform
 * admin's own lapsed trial mustn't shut them out of running the service.
 */
export const OPEN_WHEN_LOCKED = ["/settings/plan", "/settings/data", "/api/export", "/settings/account", "/settings/security", "/settings/appearance", "/settings/workspaces", "/settings/members", "/settings/commissions", "/admin"];

/** Open as pages only, nothing under them: the menus that lead to the pages above on a phone (PQA.F17). */
const OPEN_EXACT = ["/settings", "/more"];

export const LOCKED_HOME = "/settings/plan";

export function openWhenLocked(pathname: string): boolean {
  return OPEN_EXACT.includes(pathname) || OPEN_WHEN_LOCKED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** A menu item to show as locked: the workspace is locked and the page isn't open. */
export const closedWhenLocked = (href: string, locked: boolean) => locked && !openWhenLocked(href);
