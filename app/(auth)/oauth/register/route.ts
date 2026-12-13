import { CORS_HEADERS, MAX_OAUTH_CLIENTS, countOAuthClients, isAllowedRedirectUri, oauthError, oauthJson, purgeOAuthLeftovers, registerClient } from "@/lib/oauth";
import { requestInfo } from "@/lib/request-info";
import { consumeAttempt } from "@/lib/throttle";

// RFC 7591 Dynamic Client Registration. Open, like the spec expects, but a client
// can only return to Claude's or ChatGPT's callback or a loopback app, and every
// connection still needs a signed-in "Allow". Limited, so nobody can fill the
// database by registering over and over.
export async function POST(request: Request) {
  const { ip } = await requestInfo();
  if (!(await consumeAttempt(`register:${ip ?? "unknown"}`, 20))) {
    return oauthError("too_many_requests", "Too many registrations. Wait 5 minutes and try again.", 429);
  }
  await purgeOAuthLeftovers();
  if ((await countOAuthClients()) >= MAX_OAUTH_CLIENTS) {
    return oauthError("too_many_requests", "Too many apps are registered right now. Try again tomorrow.", 429);
  }
  const body = (await request.json().catch(() => null)) as { client_name?: unknown; redirect_uris?: unknown } | null;
  const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  if (uris.length === 0 || uris.length > 5) return oauthError("invalid_redirect_uri", "Send one to five redirect_uris.");
  const refused = uris.find((u) => !isAllowedRedirectUri(u));
  if (refused) return oauthError("invalid_redirect_uri", `AliOS only accepts Claude's or ChatGPT's callback or a localhost address, not ${refused}.`);

  const name = typeof body?.client_name === "string" && body.client_name.trim() ? body.client_name.trim().slice(0, 80) : "Claude";
  const clientId = await registerClient(name, uris);
  return oauthJson(
    {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name,
      redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    201,
  );
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
