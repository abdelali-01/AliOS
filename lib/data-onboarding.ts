import "server-only";
import { and, count, eq, gt, isNotNull, isNull, ne } from "drizzle-orm";
import { db, schema } from "./db";
import type { TenantScope } from "./scope";
import { getUserSettings, saveUserSettings } from "./user-settings";
import type { ChecklistFacts } from "./onboarding";
import type { OnboardingState } from "./db/schema";

const { users, deals, clients, invoices, documents, timeEntries, apiTokens, memberships, invites, settings } = schema;

/** When this person finished first-run setup; null if they haven't. users is an account table (no RLS). */
export async function onboardedAt(userId: string): Promise<Date | null> {
  const d = await db();
  const [row] = await d.select({ at: users.onboardedAt }).from(users).where(eq(users.id, userId));
  return row?.at ?? null;
}

export async function markOnboarded(userId: string) {
  const d = await db();
  await d.update(users).set({ onboardedAt: new Date() }).where(and(eq(users.id, userId), isNull(users.onboardedAt)));
}

/** Merges into the person's onboarding progress (user_settings.onboarding). */
export async function patchOnboarding(userId: string, patch: Partial<OnboardingState>) {
  const current = await getUserSettings(userId);
  await saveUserSettings(userId, { onboarding: { ...current.onboarding, ...patch } });
}

/** The checklist's facts for this person in this workspace, all read through the workspace's scope. */
export async function checklistFacts(scope: TenantScope, opts: { team: boolean; canManage: boolean }): Promise<ChecklistFacts> {
  const d = await db(scope);
  const ws = scope.workspaceId;
  const [[lead], [client], [invoice], [doc], [focus], [token], [business], [member], [invite], me, at] = await Promise.all([
    d.select({ n: count() }).from(deals).where(eq(deals.workspaceId, ws)),
    d.select({ n: count() }).from(clients).where(eq(clients.workspaceId, ws)),
    d.select({ n: count() }).from(invoices).where(eq(invoices.workspaceId, ws)),
    d.select({ n: count() }).from(documents).where(eq(documents.workspaceId, ws)),
    d
      .select({ n: count() })
      .from(timeEntries)
      .where(and(eq(timeEntries.workspaceId, ws), eq(timeEntries.ownerId, scope.userId), eq(timeEntries.mode, "focus"), isNotNull(timeEntries.endedAt))),
    d
      .select({ n: count() })
      .from(apiTokens)
      .where(and(eq(apiTokens.workspaceId, ws), eq(apiTokens.ownerId, scope.userId), isNull(apiTokens.revokedAt))),
    d.select({ name: settings.businessName, logo: settings.logo }).from(settings).where(eq(settings.workspaceId, ws)),
    // memberships is an account table: no RLS, filtered by the workspace itself.
    (await db()).select({ n: count() }).from(memberships).where(and(eq(memberships.workspaceId, ws), ne(memberships.userId, scope.userId))),
    opts.team && opts.canManage ? d.select({ n: count() }).from(invites).where(and(eq(invites.workspaceId, ws), isNull(invites.acceptedAt), isNull(invites.revokedAt), gt(invites.expiresAt, new Date()))) : Promise.resolve([{ n: 0 }]),
    getUserSettings(scope.userId),
    onboardedAt(scope.userId),
  ]);
  return {
    onboarded: !!at,
    canManage: opts.canManage,
    team: opts.team,
    businessName: !!business?.name?.trim(),
    logo: !!business?.logo,
    leads: lead.n,
    clients: client.n,
    documents: invoice.n + doc.n,
    focusBlocks: focus.n,
    calendar: !!me.googleRefreshToken,
    claude: token.n > 0,
    others: member.n + invite.n,
    tourDone: !!me.onboarding.tourDoneAt,
  };
}
