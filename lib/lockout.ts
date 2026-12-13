import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { TenantScope } from "./scope";
import { planState } from "./subscriptions";
import { isLockedOut } from "./standing";
import { LOCKED_HOME, openWhenLocked } from "./locked-paths";

// A locked workspace (P5.8) can pay or export, and nothing else.
// - Writes: the database runs every query of a locked workspace read-only
//   (lib/db/index.ts, migration 0019), whichever route it comes from.
// - Pages and server actions: requireWorkspace() sends anything else to the
//   Plan page, using the path the proxy passes along (proxy.ts).
// - Claude (MCP): refused outright (app/api/mcp/route.ts).

/** The request header proxy.ts sets to the path being opened. */
export const PATH_HEADER = "x-alios-path";

// The open list lives in lib/locked-paths.ts, so the menus can read it too (PQA.F17).
export { OPEN_WHEN_LOCKED, LOCKED_HOME, openWhenLocked } from "./locked-paths";

export async function workspaceLocked(scope: TenantScope, now?: Date): Promise<boolean> {
  // A personal workspace covered by a Team seat is open while the seat is (lib/coverage.ts).
  // Without `now`, the page's shared plan state is used (lib/per-request.ts).
  return isLockedOut((await planState(scope, now)).terms, now ?? new Date());
}

/**
 * Sends a locked workspace's request to the Plan page unless its path is open.
 * Without the proxy's header (tests, scripts) it does nothing: the read-only
 * database still refuses every write.
 */
export async function enforceLockout(scope: TenantScope): Promise<void> {
  let path: string | null = null;
  try {
    path = (await headers()).get(PATH_HEADER);
  } catch {
    return; // Outside a request.
  }
  if (!path || openWhenLocked(path)) return;
  if (await workspaceLocked(scope)) redirect(`${LOCKED_HOME}?locked=1`);
}
