import "server-only";
import type { TenantScope } from "./scope";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, count, eq, gt, isNull, lt, notExists } from "drizzle-orm";
import { db, schema } from "./db";
import { hashToken } from "./api-tokens";
import { appUrl } from "./google";
import { SCOPES, clientLabelFor, parseScopes, type Scope } from "./scopes";

// A minimal OAuth 2.1 authorization server so claude.ai (web and mobile) and
// ChatGPT can add AliOS as a custom connector: discovery, Dynamic Client
// Registration, authorization code with PKCE (S256), and refresh. Access tokens
// are ordinary api_tokens rows, so /api/mcp checks them like personal tokens.

const { oauthClients, oauthCodes } = schema;

const CODE_TTL_MS = 5 * 60 * 1000;

/** Where Claude and ChatGPT send people back after consent. Anything else must be a loopback app (Claude Code, MCP Inspector). */
const ASSISTANT_CALLBACKS = [
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
  // ChatGPT uses this one when the server sends `iss` with the code (RFC 9207), as AliOS does.
  "https://chatgpt.com/connector_platform_oauth_redirect",
];
/** ChatGPT's per-connector callback, used by servers without RFC 9207. */
const CHATGPT_CALLBACK = /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/;

export function mcpResourceUrl() {
  return `${appUrl()}/api/mcp`;
}

export function protectedResourceMetadataUrl() {
  return `${appUrl()}/.well-known/oauth-protected-resource/api/mcp`;
}

export function protectedResourceMetadata() {
  return {
    resource: mcpResourceUrl(),
    authorization_servers: [appUrl()],
    scopes_supported: [...SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "AliOS",
  };
}

export function authorizationServerMetadata() {
  const base = appUrl();
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    scopes_supported: [...SCOPES],
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    // The redirect after consent carries `iss`, so clients can check who answered.
    authorization_response_iss_parameter_supported: true,
  };
}

/** Public endpoints read by browser-based clients too; no cookies are involved. */
export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version",
  "Cache-Control": "no-store",
};

export function oauthJson(body: unknown, status = 200) {
  return Response.json(body, { status, headers: CORS_HEADERS });
}

export function oauthError(error: string, description: string, status = 400) {
  return oauthJson({ error, error_description: description }, status);
}

export function isAllowedRedirectUri(uri: string) {
  if (ASSISTANT_CALLBACKS.includes(uri) || CHATGPT_CALLBACK.test(uri)) return true;
  try {
    const url = new URL(uri);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

export async function registerClient(name: string, redirectUris: string[]) {
  const clientId = `alios_client_${randomBytes(16).toString("base64url")}`;
  const d = await db();
  await d.insert(oauthClients).values({ clientId, name, redirectUris });
  return clientId;
}

export async function findClient(clientId: string) {
  const d = await db();
  return d.query.oauthClients.findFirst({ where: eq(oauthClients.clientId, clientId) });
}

const UNUSED_CLIENT_MS = 24 * 60 * 60 * 1000;
export const MAX_OAUTH_CLIENTS = 200;

/** Removes used-up codes, and clients that registered a day ago and never connected: registering is open to anyone. */
// scoped: clean-up job across all workspaces (cron), by design
export async function purgeOAuthLeftovers() {
  const d = await db("system");
  await d.delete(oauthCodes).where(lt(oauthCodes.expiresAt, new Date()));
  await d.delete(oauthClients).where(
    and(
      lt(oauthClients.createdAt, new Date(Date.now() - UNUSED_CLIENT_MS)),
      notExists(d.select({ id: schema.apiTokens.id }).from(schema.apiTokens).where(eq(schema.apiTokens.oauthClientId, oauthClients.clientId))),
      notExists(d.select({ id: oauthCodes.id }).from(oauthCodes).where(eq(oauthCodes.clientId, oauthClients.clientId))),
    )
  );
}

export async function countOAuthClients() {
  const d = await db();
  const [row] = await d.select({ n: count() }).from(oauthClients);
  return row.n;
}

export type AuthorizeRequest = {
  clientId: string;
  /** The name the client gave itself. Anyone can claim any name, so it's never shown as fact. */
  clientName: string;
  /** Who it really is, from where it returns after consent. */
  clientLabel: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  /** What the client asked for; the consent screen can narrow it. */
  scopes: Scope[];
};

/**
 * Checks an /oauth/authorize request. Errors before the redirect URI is trusted
 * are shown on the page; later ones go back to the client, as OAuth asks.
 */
export async function checkAuthorizeRequest(
  params: URLSearchParams,
): Promise<{ ok: AuthorizeRequest } | { pageError: string } | { redirectError: string; redirectUri: string; state: string }> {
  const clientId = params.get("client_id") ?? "";
  const redirectUri = params.get("redirect_uri") ?? "";
  const state = params.get("state") ?? "";
  const client = clientId ? await findClient(clientId) : undefined;
  if (!client) return { pageError: "This app isn't registered with AliOS. Remove the connector in Claude and add it again." };
  if (!client.redirectUris.includes(redirectUri)) return { pageError: "This app asked to return to an address it didn't register." };

  if (params.get("response_type") !== "code") return { redirectError: "unsupported_response_type", redirectUri, state };
  const codeChallenge = params.get("code_challenge") ?? "";
  if (params.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) {
    return { redirectError: "invalid_request", redirectUri, state };
  }
  return { ok: { clientId, clientName: client.name, clientLabel: clientLabelFor(client.redirectUris), redirectUri, codeChallenge, state, scopes: parseScopes(params.get("scope")) } };
}

export function redirectWith(redirectUri: string, values: Record<string, string>) {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(values)) if (v) url.searchParams.set(k, v);
  return url.toString();
}

export async function createAuthorizationCode(scope: TenantScope, req: AuthorizeRequest, scopes: Scope[]) {
  const code = randomBytes(32).toString("base64url");
  const d = await db(scope);
  await d.insert(oauthCodes).values({
    codeHash: hashToken(code),
    clientId: req.clientId,
    workspaceId: scope.workspaceId, ownerId: scope.userId,
    redirectUri: req.redirectUri,
    codeChallenge: req.codeChallenge,
    scopes,
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });
  return code;
}

function pkceMatches(verifier: string, challenge: string) {
  const computed = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const expected = Buffer.from(challenge);
  return computed.length === expected.length && timingSafeEqual(computed, expected);
}

// scoped: found by the code's own hash (the credential); it carries the workspace it was issued for
/** Uses up a code. Returns the workspace, person and granted scopes when the code, client, redirect URI and PKCE verifier all match. */
export async function redeemAuthorizationCode(code: string, clientId: string, redirectUri: string, verifier: string) {
  const d = await db("system");
  // Marking it used in the same statement makes a code single use even under a race.
  const [row] = await d
    .update(oauthCodes)
    .set({ usedAt: new Date() })
    .where(and(eq(oauthCodes.codeHash, hashToken(code)), isNull(oauthCodes.usedAt), gt(oauthCodes.expiresAt, new Date())))
    .returning();
  if (!row || row.clientId !== clientId || row.redirectUri !== redirectUri) return null;
  if (!pkceMatches(verifier, row.codeChallenge)) return null;
  return { scope: { workspaceId: row.workspaceId, userId: row.ownerId }, scopes: parseScopes(row.scopes) };
}
