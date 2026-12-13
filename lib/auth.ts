import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { getSession } from "./session";
import { findActiveSession, type AuthSession } from "./sessions";
import { resolveWorkspace, type CurrentWorkspace } from "./workspaces";
import { adminNeedsTwoFactor, platformRole, type AdminRole } from "./platform-admin";
import { enforceLockout } from "./lockout";

export type CurrentUser = { id: string; name: string; email: string };

import type { TenantScope } from "./scope";
export type { TenantScope };

/**
 * A fully signed-in browser, even one whose email isn't confirmed yet. Only the
 * confirm-your-email screens use this directly; everything else uses requireAuth.
 */
export const requireSignedIn = cache(async (): Promise<{ user: CurrentUser & { emailVerified: boolean }; session: AuthSession }> => {
  const session = await getSession();
  if (!session.userId) redirect("/login");

  const d = await db();
  const user = await d.query.users.findFirst({
    where: eq(schema.users.id, session.userId),
    columns: { id: true, name: true, email: true, totpEnabled: true, emailVerifiedAt: true, blockedAt: true },
  });
  if (!user) redirect("/login");
  // Blocked by an admin (P7.3): their sessions were ended; this catches a cookie in flight.
  if (user.blockedAt) redirect("/login?blocked=1");
  if (!session.mfa) redirect(user.totpEnabled ? "/login/verify" : "/setup/2fa");

  // Signed out from another device, expired, or a cookie from before sessions existed.
  const row = await findActiveSession(session.sid, user.id);
  if (!row) redirect("/login");

  return { user: { id: user.id, name: user.name, email: user.email, emailVerified: !!user.emailVerifiedAt }, session: row };
});

/**
 * The signed-in user and the session row behind this browser. Anything less
 * (no cookie, code not yet entered, session revoked, email not confirmed) is
 * sent to the right step.
 */
export const requireAuth = cache(async (): Promise<{ user: CurrentUser; session: AuthSession }> => {
  const { user, session } = await requireSignedIn();
  if (!user.emailVerified) redirect("/verify-email");
  return { user: { id: user.id, name: user.name, email: user.email }, session };
});

/**
 * The single gate for workspace data: the user, the workspace this browser is
 * in (membership re-checked on every request) and the scope to pass to queries.
 */
export const requireWorkspace = cache(async (): Promise<{ user: CurrentUser; workspace: CurrentWorkspace; scope: TenantScope; session: AuthSession }> => {
  const { user, session } = await requireAuth();
  const workspace = await resolveWorkspace(user.id, session.id, session.workspaceId);
  const scope: TenantScope = { workspaceId: workspace.id, userId: user.id, role: workspace.role };
  // A locked workspace only opens its Plan, Export and your own settings (P5.8).
  await enforceLockout(scope);
  return { user, workspace, scope, session };
});

/** The same checks as requireWorkspace, for JSON routes: null instead of a redirect. */
export async function currentScopeOrNull(): Promise<{ user: CurrentUser; scope: TenantScope } | null> {
  const session = await getSession();
  if (!session.userId || !session.mfa) return null;
  const d = await db();
  const user = await d.query.users.findFirst({
    where: eq(schema.users.id, session.userId),
    columns: { id: true, name: true, email: true, emailVerifiedAt: true, blockedAt: true },
  });
  if (!user || !user.emailVerifiedAt || user.blockedAt) return null;
  const row = await findActiveSession(session.sid, user.id);
  if (!row) return null;
  const workspace = await resolveWorkspace(user.id, row.id, row.workspaceId);
  return { user: { id: user.id, name: user.name, email: user.email }, scope: { workspaceId: workspace.id, userId: user.id, role: workspace.role } };
}

/**
 * A fully signed-in browser's person, confirmed email or not, else null. For
 * pages anyone may open that change when you're signed in (an invite link).
 */
export async function signedInUserOrNull(): Promise<CurrentUser | null> {
  const session = await getSession();
  if (!session.userId || !session.mfa) return null;
  const d = await db();
  const user = await d.query.users.findFirst({ where: eq(schema.users.id, session.userId), columns: { id: true, name: true, email: true, blockedAt: true } });
  if (!user || user.blockedAt || !(await findActiveSession(session.sid, user.id))) return null;
  return { id: user.id, name: user.name, email: user.email };
}

/** The same checks as requireAuth, for JSON routes: null instead of a redirect. */
export async function currentUserOrNull(): Promise<CurrentUser | null> {
  return (await currentScopeOrNull())?.user ?? null;
}

/** The signed-in user, for account-level pages and actions (security, sessions). Workspace data uses requireWorkspace. */
export async function requireUser(): Promise<CurrentUser> {
  return (await requireAuth()).user;
}

/**
 * For the second-factor screens: password checked, code not yet. A full or
 * signed-out cookie doesn't count, and neither does one from before the
 * password or 2FA last changed.
 */
export async function requirePendingUser() {
  const session = await getSession();
  if (!session.userId) redirect("/login");
  if (session.mfa || session.sid) redirect("/");
  if (!session.pendingUntil || session.pendingUntil < Date.now()) redirect("/login");
  const d = await db();
  const user = await d.query.users.findFirst({
    where: eq(schema.users.id, session.userId),
  });
  if (!user || session.epoch !== user.authEpoch) redirect("/login");
  return { user, session };
}

/**
 * The founder's admin area (P7.1). Anyone else signed in gets a plain 404, so
 * /admin doesn't even admit it exists; signed-out visitors go to sign in first.
 */
export const requirePlatformAdmin = cache(async (): Promise<{ user: CurrentUser; session: AuthSession; adminRole: AdminRole }> => {
  const ctx = await requireAuth();
  const adminRole = await platformRole(ctx.user.id);
  if (!adminRole) notFound();
  if (await adminNeedsTwoFactor(ctx.user.id)) redirect("/settings/security?need=2fa");
  return { ...ctx, adminRole };
});

/** Owner-only parts of the console (P7.7): who runs it. Admins get the same 404 as anyone else. */
export async function requirePlatformOwner() {
  const ctx = await requirePlatformAdmin();
  if (ctx.adminRole !== "owner") notFound();
  return ctx;
}

/**
 * Money, invoices and the vault are for owners and admins (P3.3). Pages under
 * them call this; the database refuses members too (migration 0007).
 */
export async function requireMoneyAccess() {
  const ctx = await requireWorkspace();
  if (ctx.workspace.role !== "owner" && ctx.workspace.role !== "admin") notFound();
  return ctx;
}
