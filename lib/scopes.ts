/**
 * What an assistant connected over MCP may do. Read is always included; write
 * and delete are chosen on the consent screen or when creating a token.
 */
export const SCOPES = ["read", "write", "delete"] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_LABEL: Record<Scope, string> = {
  read: "Read your leads, projects, tasks, plan, time, content, files and money records",
  write: "Add and change leads, meetings, tasks, goals, time, documents and scripts",
  delete: "Delete tasks, meetings, decisions, goals and time entries (each can be undone)",
};

export const DEFAULT_SCOPES: Scope[] = ["read", "write"];

/**
 * Reads an OAuth `scope` string or a form's choices. "alios" is the scope
 * connections asked for before scopes existed: read and write. Nothing asked
 * means the least: read only. More has to be ticked on the consent screen.
 */
export function parseScopes(raw: string | string[] | null | undefined): Scope[] {
  const words = (Array.isArray(raw) ? raw : (raw ?? "").split(/\s+/)).filter(Boolean);
  if (!words.length) return ["read"];
  const set = new Set<Scope>(["read"]);
  for (const w of words) {
    if (w === "alios") DEFAULT_SCOPES.forEach((s) => set.add(s));
    else if ((SCOPES as readonly string[]).includes(w)) set.add(w as Scope);
  }
  // Deleting is only offered alongside writing.
  if (set.has("delete")) set.add("write");
  return SCOPES.filter((s) => set.has(s));
}

/** The assistant behind an OAuth client, from where it returns after consent. */
export function clientLabelFor(redirectUris: string[]) {
  if (redirectUris.some((u) => u.startsWith("https://chatgpt.com/"))) return "ChatGPT";
  if (redirectUris.some((u) => /^https:\/\/claude\.(ai|com)\//.test(u))) return "Claude";
  return "Local app";
}
