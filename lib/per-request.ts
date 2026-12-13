import "server-only";
import { cache } from "react";
import type { TenantScope } from "./scope";

/**
 * One result per page render for the same workspace, person and role.
 *
 * A page is many server components (the layout's sidebar, banner, plan box,
 * the page itself), and each asks for what it needs: the workspace's plan,
 * settings, stages. Without this, every one of them goes to the database again.
 * Measured on staging (2026-12-03): Home ran ~65 small transactions, about 30 of
 * them repeats of the same plan and workspace lookups.
 *
 * Built on React's cache(), which is scoped to one request, and only memoizes
 * while React renders. Server actions and route handlers call straight through,
 * so a change they make is never hidden by an older read. Only for reads.
 * The key is the scope's values, not the object, so any caller with the same
 * workspace, person and role shares the result.
 */
export function perScope<T>(read: (scope: TenantScope) => Promise<T>): (scope: TenantScope) => Promise<T> {
  const memo = cache((workspaceId: string, userId: string, role: TenantScope["role"]) => read({ workspaceId, userId, role }));
  return (scope) => memo(scope.workspaceId, scope.userId, scope.role);
}
