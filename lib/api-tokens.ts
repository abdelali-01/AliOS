import "server-only";
import type { TenantScope } from "./scope";
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import { DEFAULT_SCOPES, parseScopes, type Scope } from "./scopes";

const { apiTokens } = schema;

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Creates a token and returns it in plain text, the only time it is visible. */
export async function createApiToken(scope: TenantScope, name: string, scopes: Scope[] = DEFAULT_SCOPES, clientLabel = "Claude") {
  const token = newSecret("alios_");
  const d = await db(scope);
  await d.insert(apiTokens).values({ workspaceId: scope.workspaceId, ownerId: scope.userId, name, tokenHash: hashToken(token), prefix: token.slice(0, 12), scopes, clientLabel });
  return token;
}

export async function listApiTokens(scope: TenantScope) {
  const d = await db(scope);
  return d
    .select({
      id: apiTokens.id,
      name: apiTokens.name,
      prefix: apiTokens.prefix,
      scopes: apiTokens.scopes,
      clientLabel: apiTokens.clientLabel,
      lastUsedAt: apiTokens.lastUsedAt,
      createdAt: apiTokens.createdAt,
    })
    .from(apiTokens)
    .where(and(and(eq(apiTokens.workspaceId, scope.workspaceId), eq(apiTokens.ownerId, scope.userId)), isNull(apiTokens.revokedAt)))
    .orderBy(desc(apiTokens.createdAt));
}

export async function revokeApiToken(scope: TenantScope, id: string) {
  const d = await db(scope);
  await d
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, id), and(eq(apiTokens.workspaceId, scope.workspaceId), eq(apiTokens.ownerId, scope.userId))));
}

/**
 * Cuts off every assistant a person connected, in every workspace: all tokens,
 * their refresh tokens and any code not yet exchanged. Used when their password
 * is reset or they lock everyone else out, so it's account-wide on purpose.
 */
// scoped: account-wide on purpose: a person's tokens in every workspace (password reset, lock-out)
export async function revokeAllApiTokens(userId: string) {
  const d = await db("system");
  await d
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.ownerId, userId), isNull(apiTokens.revokedAt)));
  await d.delete(schema.oauthCodes).where(eq(schema.oauthCodes.ownerId, userId));
}

/** How long an OAuth access token lasts before Claude uses its refresh token. */
export const OAUTH_TOKEN_TTL_SECONDS = 60 * 60;
/** An assistant unused for this long must connect again. */
const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
/** A client whose answer got lost may retry with the old token for this long; that isn't theft. */
const REFRESH_RETRY_MS = 60_000;

function newSecret(prefix: string) {
  return `${prefix}${randomBytes(32).toString("base64url")}`;
}

/** A token for an OAuth client (claude.ai, ChatGPT), listed and revoked like any other. */
export async function createOAuthToken(scope: TenantScope, name: string, oauthClientId: string, scopes: Scope[], clientLabel: string) {
  const token = newSecret("alios_");
  const refreshToken = newSecret("aliosr_");
  const d = await db(scope);
  await d.insert(apiTokens).values({
    workspaceId: scope.workspaceId, ownerId: scope.userId,
    name,
    tokenHash: hashToken(token),
    prefix: token.slice(0, 12),
    scopes,
    clientLabel,
    oauthClientId,
    refreshHash: hashToken(refreshToken),
    refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    expiresAt: new Date(Date.now() + OAUTH_TOKEN_TTL_SECONDS * 1000),
  });
  return { token, refreshToken };
}

/**
 * Swaps a refresh token for a new pair on the same row, so revoking it still
 * works. A token that was already swapped is someone else's copy, or the real
 * client's: either way one of them is out of date, so the connection ends.
 */
// scoped: found by the refresh token's own hash; the token keeps the workspace it was issued for
export async function refreshOAuthToken(refreshToken: string, oauthClientId: string) {
  if (!refreshToken.startsWith("aliosr_")) return null;
  const d = await db("system");
  const hash = hashToken(refreshToken);
  const row = await d.query.apiTokens.findFirst({
    where: and(eq(apiTokens.refreshHash, hash), isNull(apiTokens.revokedAt)),
  });
  if (!row) {
    const reused = await d.query.apiTokens.findFirst({
      where: and(eq(apiTokens.previousRefreshHash, hash), isNull(apiTokens.revokedAt)),
    });
    if (reused && reused.oauthClientId === oauthClientId && Date.now() - (reused.refreshedAt?.getTime() ?? 0) > REFRESH_RETRY_MS) {
      await d.update(apiTokens).set({ revokedAt: new Date() }).where(eq(apiTokens.id, reused.id));
    }
    return null;
  }
  if (row.oauthClientId !== oauthClientId) return null;
  if (row.refreshExpiresAt && row.refreshExpiresAt.getTime() <= Date.now()) return null;
  const token = newSecret("alios_");
  const next = newSecret("aliosr_");
  // Conditional on the old hash, so two requests at once can't both win.
  const swapped = await d
    .update(apiTokens)
    .set({
      tokenHash: hashToken(token),
      prefix: token.slice(0, 12),
      refreshHash: hashToken(next),
      previousRefreshHash: hash,
      refreshedAt: new Date(),
      refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      expiresAt: new Date(Date.now() + OAUTH_TOKEN_TTL_SECONDS * 1000),
    })
    .where(and(eq(apiTokens.id, row.id), eq(apiTokens.refreshHash, hash)))
    .returning({ id: apiTokens.id });
  if (!swapped.length) return null;
  return { token, refreshToken: next, scopes: parseScopes(row.scopes) };
}

export type VerifiedToken = { scope: TenantScope; tokenId: string; scopes: Scope[]; clientLabel: string };

/**
 * Returns the workspace and person behind a valid, unrevoked, unexpired token and
 * what it may do, or null. A token only works while its owner is still a member
 * of the workspace it was made in.
 */
// scoped: found by the token's own hash (the credential); the membership join checks its workspace
export async function verifyApiToken(token: string): Promise<VerifiedToken | null> {
  if (!token.startsWith("alios_") || token.length < 40) return null;
  const d = await db("system");
  const [row] = await d
    .select({ token: apiTokens, role: schema.memberships.role })
    .from(apiTokens)
    .innerJoin(schema.memberships, and(eq(schema.memberships.workspaceId, apiTokens.workspaceId), eq(schema.memberships.userId, apiTokens.ownerId)))
    // A deleted workspace answers no token, even while it can be restored (PQA.F4).
    .innerJoin(schema.workspaces, and(eq(schema.workspaces.id, apiTokens.workspaceId), isNull(schema.workspaces.deletedAt)))
    // A blocked account's tokens answer nothing (P7.3), Claude's MCP access included.
    .innerJoin(schema.users, and(eq(schema.users.id, apiTokens.ownerId), isNull(schema.users.blockedAt)))
    .where(and(eq(apiTokens.tokenHash, hashToken(token)), isNull(apiTokens.revokedAt)))
    .limit(1)
    // The token acts with its owner's role now, not the one they had when it was made.
    .then((rows) => rows.map((r) => ({ ...r.token, role: r.role })));
  if (!row) return null;
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return null;
  // Record use, at most once a minute.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await d.update(apiTokens).set({ lastUsedAt: new Date() }).where(and(eq(apiTokens.id, row.id), eq(apiTokens.workspaceId, row.workspaceId)));
  }
  return { scope: { workspaceId: row.workspaceId, userId: row.ownerId, role: row.role }, tokenId: row.id, scopes: parseScopes(row.scopes), clientLabel: row.clientLabel ?? "Claude" };
}
