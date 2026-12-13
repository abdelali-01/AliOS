import {
  createMcpHandler,
  hostHeaderValidationResponse,
  localhostAllowedOrigins,
  originValidationResponse,
} from "@modelcontextprotocol/server";
import { verifyApiToken } from "@/lib/api-tokens";
import { createAliosServer } from "@/lib/mcp/server";
import { mcpAllowedHosts } from "@/lib/mcp/hosts";
import { protectedResourceMetadataUrl } from "@/lib/oauth";
import { parseScopes } from "@/lib/scopes";
import { workspaceLocked } from "@/lib/lockout";
import { t } from "@/lib/i18n";
import type { Role } from "@/lib/db/schema";

// MCP endpoint for Claude Desktop / Claude Code (a personal access token from
// Settings → AI connections, sent as "Authorization: Bearer alios_…") and for
// claude.ai and ChatGPT connectors, which get the same kind of token through
// OAuth (lib/oauth.ts). The token's scopes decide which tools are listed.

const handler = createMcpHandler(({ authInfo }) => {
  if (!authInfo?.clientId) throw new Error("Missing authentication");
  const extra = (authInfo.extra ?? {}) as { tokenId?: string; clientLabel?: string; workspaceId?: string; role?: Role };
  if (!extra.workspaceId) throw new Error("Missing workspace");
  return createAliosServer({
    // The token's own workspace and person: verifyApiToken checked the membership.
    scope: { workspaceId: extra.workspaceId, userId: authInfo.clientId, role: extra.role ?? "member" },
    tokenId: extra.tokenId ?? null,
    scopes: parseScopes(authInfo.scopes),
    clientLabel: extra.clientLabel ?? "Claude",
  });
});

function unauthorized(message: string) {
  return Response.json(
    { error: "invalid_token", error_description: message },
    {
      status: 401,
      // resource_metadata is how claude.ai finds the OAuth endpoints (RFC 9728).
      headers: {
        "WWW-Authenticate": `Bearer realm="alios", error="invalid_token", resource_metadata="${protectedResourceMetadataUrl()}"`,
      },
    },
  );
}

async function serve(request: Request) {
  // Blocks DNS rebinding and calls from web pages on other sites.
  const hosts = mcpAllowedHosts(request.headers.get("host"));
  const rejected =
    hostHeaderValidationResponse(request, hosts) ??
    originValidationResponse(request, [...localhostAllowedOrigins(), ...hosts.filter((h) => h !== "localhost")]);
  if (rejected) return rejected;

  const header = request.headers.get("authorization") ?? "";
  const token = header.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return unauthorized("Add an Authorization: Bearer header with a token from AliOS → Settings → AI connections.");
  const verified = await verifyApiToken(token);
  if (!verified) return unauthorized("This token is unknown or was revoked. Create a new one in AliOS → Settings → AI connections.");
  // A locked workspace can pay or export, and nothing else (P5.8).
  if (await workspaceLocked(verified.scope)) {
    return Response.json({ error: "workspace_locked", error_description: t("standing.lockedMcp") }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  return handler.fetch(request, {
    authInfo: {
      token,
      clientId: verified.scope.userId,
      scopes: verified.scopes,
      extra: { tokenId: verified.tokenId, clientLabel: verified.clientLabel, workspaceId: verified.scope.workspaceId, role: verified.scope.role },
    },
  });
}

export { serve as GET, serve as POST, serve as DELETE };
