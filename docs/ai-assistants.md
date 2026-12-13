# AI assistants (MCP): Claude and ChatGPT

AliOS serves an MCP endpoint at `/api/mcp`, so Claude (claude.ai, Desktop, Code) and ChatGPT can work in AliOS: leads, projects, tasks, plan, time, documents and content. The vault is never exposed and money records are read-only.

Each connection has scopes, chosen on the consent screen or when creating a token: `read` (always), `write`, and `delete`. Only the tools a connection's scopes allow are listed. Every change an assistant makes is recorded in `ai_changes` and listed in Settings → AI connections (`/settings/claude`), where each one can be undone (refused if the record changed again since).

**claude.ai (web and phone):** AliOS must be on a public HTTPS address with `APP_URL` set to it, because claude.ai connects from Anthropic's servers. In claude.ai, open Settings → Connectors → Add custom connector and paste `<APP_URL>/api/mcp`. Claude finds the OAuth endpoints (`/.well-known/oauth-protected-resource`, `/oauth/register`, `/oauth/authorize`, `/oauth/token`), asks you to sign in to AliOS and choose its scopes, and gets a token that shows up in Settings → AI connections, where you can revoke it. Leave the connector's client ID and secret empty.

**ChatGPT (developer mode: Plus, Pro, Business, Enterprise):** Settings → Apps & Connectors → Advanced settings → Developer mode on, then create a connector with `<APP_URL>/api/mcp` and OAuth. It registers itself (DCR) with ChatGPT's callback `https://chatgpt.com/connector_platform_oauth_redirect` (or `https://chatgpt.com/connector/oauth/<id>`), both allowed. ChatGPT gets the same tools, plus `search`/`fetch` for its search mode; it ignores MCP prompts.

**Claude Desktop / Claude Code (personal token):**

1. Settings → AI connections (`/settings/claude`) → create a token, ticking Write and Delete as wanted (shown once; only its hash is stored).
2. Claude Code: `claude mcp add --transport http alios <APP_URL>/api/mcp --header "Authorization: Bearer <token>"`
3. Claude Desktop: add the `mcp-remote` snippet shown in Settings to `claude_desktop_config.json` and restart Claude.

Tools live in `lib/mcp/tools/*` and call the same operations as the app's server actions (`lib/ops/*`), so rules, activity logs and client links behave the same. Prompts (Claude only): `alios_write_proposal`, `alios_write_reel_script`, `alios_weekly_review`.

Check the endpoint against the demo with `ALIOS_TOKEN=… ALIOS_READ_TOKEN=… ALIOS_MCP_URL=http://localhost:3310/api/mcp npm run mcp:smoke` (a read+write+delete token, and optionally a read-only one; it writes one "Smoke test" draft on your first lead and adds then deletes a task).

