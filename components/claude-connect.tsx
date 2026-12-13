"use client";

import { useActionState, useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { createMcpToken, type TokenState } from "@/app/actions/settings";
import { useToast } from "./ui/toaster";

export function CopyBlock({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[13px] font-medium">{label}</span>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              toast({ title: "Your browser blocked the clipboard. Select the text and copy it.", tone: "error" });
            }
          }}
          className="btn btn-ghost btn-sm"
        >
          {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-lg bg-[#0f0e1a] px-3 py-2.5 font-mono text-[12.5px] leading-relaxed text-[#f5f3fd]">{value}</pre>
    </div>
  );
}

/** Create a token, then show it once with ready-to-paste setup for Claude. */
export function ClaudeConnect({ endpoint }: { endpoint: string }) {
  const [state, action, pending] = useActionState<TokenState, FormData>(createMcpToken, undefined);
  const token = state?.token;
  const desktop = JSON.stringify(
    {
      mcpServers: {
        alios: {
          command: "npx",
          args: ["-y", "mcp-remote", endpoint, "--header", "Authorization:${ALIOS_AUTH}"],
          env: { ALIOS_AUTH: `Bearer ${token ?? "<token>"}` },
        },
      },
    },
    null,
    2,
  );

  return (
    <div className="space-y-5">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1">
          <label htmlFor="token-name" className="label">New access token</label>
          <input id="token-name" name="name" required placeholder="Claude Desktop on my laptop" className="input" />
        </div>
        <button type="submit" disabled={pending} className="btn btn-primary">
          <KeyRound size={15} aria-hidden /> {pending ? "Creating…" : "Create token"}
        </button>
        <fieldset className="flex w-full flex-wrap gap-x-5 gap-y-1 text-[13.5px]">
          <legend className="sr-only">What the token may do</legend>
          <label className="flex min-h-11 items-center gap-2 text-muted">
            <input type="checkbox" checked disabled className="size-4 accent-primary" /> Read
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" name="scope" value="write" defaultChecked className="size-4 accent-primary" /> Write
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" name="scope" value="delete" className="size-4 accent-primary" /> Delete (undoable)
          </label>
        </fieldset>
      </form>
      {state?.error && <p className="font-medium text-late">{state.error}</p>}

      {token && (
        <div className="space-y-4 rounded-xl border border-due/40 bg-due-soft/40 p-4">
          <p className="font-semibold">Copy this token now. AliOS won&apos;t show it again.</p>
          <CopyBlock label="Token" value={token} />
          <CopyBlock label="Claude Code: run in a terminal" value={`claude mcp add --transport http alios ${endpoint} --header "Authorization: Bearer ${token}"`} />
          <CopyBlock label="Claude Desktop: add to claude_desktop_config.json, then restart Claude" value={desktop} />
        </div>
      )}
    </div>
  );
}
