import { createOAuthToken, OAUTH_TOKEN_TTL_SECONDS, refreshOAuthToken } from "@/lib/api-tokens";
import { CORS_HEADERS, findClient, oauthError, oauthJson, redeemAuthorizationCode } from "@/lib/oauth";
import { clientLabelFor, type Scope } from "@/lib/scopes";

function tokens(pair: { token: string; refreshToken: string }, scopes: Scope[]) {
  return oauthJson({
    access_token: pair.token,
    token_type: "bearer",
    expires_in: OAUTH_TOKEN_TTL_SECONDS,
    refresh_token: pair.refreshToken,
    scope: scopes.join(" "),
  });
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return oauthError("invalid_request", "Send the request as application/x-www-form-urlencoded.");
  const get = (k: string) => String(form.get(k) ?? "");

  const client = await findClient(get("client_id"));
  if (!client) return oauthError("invalid_client", "Unknown client_id.", 401);

  if (get("grant_type") === "authorization_code") {
    const granted = await redeemAuthorizationCode(get("code"), client.clientId, get("redirect_uri"), get("code_verifier"));
    if (!granted) return oauthError("invalid_grant", "The code is invalid, expired, already used, or the PKCE verifier doesn't match.");
    const label = clientLabelFor(client.redirectUris);
    const pair = await createOAuthToken(granted.scope, `${client.name} (connector)`, client.clientId, granted.scopes, label);
    return tokens(pair, granted.scopes);
  }

  if (get("grant_type") === "refresh_token") {
    // The new pair keeps the scopes allowed at consent.
    const pair = await refreshOAuthToken(get("refresh_token"), client.clientId);
    if (!pair) return oauthError("invalid_grant", "The refresh token is unknown or was revoked.");
    return tokens(pair, pair.scopes);
  }

  return oauthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
