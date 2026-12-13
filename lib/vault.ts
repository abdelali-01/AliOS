import "server-only";
import type { TenantScope } from "./scope";
import { and, asc, desc, eq, isNotNull, isNull, lte } from "drizzle-orm";
import { db, schema } from "./db";

const { vaultItems, vaultLog, deals } = schema;

export const VAULT_UNLOCK_MINUTES = 15;

export const VAULT_KINDS = [
  "Hosting",
  "cPanel",
  "Database",
  "Admin panel",
  "Email",
  "Domain registrar",
  "API key",
  "SSH",
  "Other",
] as const;

/** Milliseconds left before the vault locks again; 0 when locked. */
export async function vaultUnlockedFor(): Promise<number> {
  // Loaded here, not at the top: notifications and the rules engine use this module
  // outside a request (cron, tests), and auth pulls in Next's request helpers.
  const { requireAuth } = await import("./auth");
  const { session } = await requireAuth();
  return session.vaultUntil ? Math.max(session.vaultUntil.getTime() - new Date().getTime(), 0) : 0;
}

// Everything except the ciphertext: listings never carry secrets.
const listColumns = {
  id: vaultItems.id,
  dealId: vaultItems.dealId,
  label: vaultItems.label,
  kind: vaultItems.kind,
  url: vaultItems.url,
  username: vaultItems.username,
  hasNotes: vaultItems.notes,
  lastRevealedAt: vaultItems.lastRevealedAt,
  updatedAt: vaultItems.updatedAt,
  renewsOn: vaultItems.renewsOn,
};

export type VaultRow = {
  id: string;
  dealId: string | null;
  dealTitle: string | null;
  label: string;
  kind: string;
  url: string | null;
  username: string | null;
  hasNotes: boolean;
  lastRevealedAt: Date | null;
  updatedAt: Date;
  renewsOn: string | null;
};

export async function listVaultItems(scope: TenantScope, dealId?: string | null): Promise<VaultRow[]> {
  const d = await db(scope);
  const where =
    dealId === undefined
      ? eq(vaultItems.workspaceId, scope.workspaceId)
      : dealId === null
        ? and(eq(vaultItems.workspaceId, scope.workspaceId), isNull(vaultItems.dealId))
        : and(eq(vaultItems.workspaceId, scope.workspaceId), eq(vaultItems.dealId, dealId));
  const rows = await d
    .select({ ...listColumns, dealTitle: deals.title })
    .from(vaultItems)
    .leftJoin(deals, eq(vaultItems.dealId, deals.id))
    .where(and(where, eq(vaultItems.workspaceId, scope.workspaceId)))
    .orderBy(vaultItems.label);
  return rows.map((r) => ({ ...r, hasNotes: Boolean(r.hasNotes) }));
}

export async function getVaultItem(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const d = await db(scope);
  return d.query.vaultItems.findFirst({ where: and(eq(vaultItems.id, id), eq(vaultItems.workspaceId, scope.workspaceId)) });
}

export async function recentVaultLog(scope: TenantScope, limit = 12) {
  const d = await db(scope);
  return d.select().from(vaultLog).where(eq(vaultLog.workspaceId, scope.workspaceId)).orderBy(desc(vaultLog.createdAt)).limit(limit);
}

export async function logVault(scope: TenantScope, itemId: string | null, itemLabel: string, action: string) {
  const d = await db(scope);
  await d.insert(vaultLog).values({ workspaceId: scope.workspaceId, ownerId: scope.userId, itemId, itemLabel, action });
}

/** Credentials with a renewal date up to `until` (YYYY-MM-DD), soonest first. No secrets. */
export async function listRenewals(scope: TenantScope, until: string) {
  const d = await db(scope);
  return d
    .select({ id: vaultItems.id, label: vaultItems.label, renewsOn: vaultItems.renewsOn, dealId: vaultItems.dealId, dealTitle: deals.title })
    .from(vaultItems)
    .leftJoin(deals, eq(vaultItems.dealId, deals.id))
    .where(and(eq(vaultItems.workspaceId, scope.workspaceId), isNotNull(vaultItems.renewsOn), lte(vaultItems.renewsOn, until)))
    .orderBy(asc(vaultItems.renewsOn));
}
