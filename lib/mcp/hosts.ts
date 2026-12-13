import { localhostAllowedHostnames } from "@modelcontextprotocol/server";

// Host names /api/mcp answers to (the SDK's DNS-rebinding guard). In production
// Cloudflare forwards the public domain (APP_URL) to Cloud Run with the Host set
// to the service's own run.app address, so that address is allowed too; Cloud Run
// sets K_SERVICE to the service name. No server-only import: tested directly.

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function hostnameOf(host: string | null) {
  if (!host) return null;
  try {
    return new URL(`http://${host}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function mcpAllowedHosts(requestHost: string | null) {
  const hosts = localhostAllowedHostnames();
  if (process.env.APP_URL) {
    try {
      hosts.push(new URL(process.env.APP_URL).hostname);
    } catch {}
  }
  const service = process.env.K_SERVICE;
  const hostname = hostnameOf(requestHost);
  // <service>-<project number>.<region>.run.app, or the older <service>-<hash>-<region code>.a.run.app.
  if (service && hostname && new RegExp(`^${escape(service.toLowerCase())}-[a-z0-9-]+(\\.[a-z0-9-]+)?\\.run\\.app$`).test(hostname)) {
    hosts.push(hostname);
  }
  return hosts;
}
