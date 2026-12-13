import { Suspense } from "react";
import { ConfirmGate } from "@/components/settings/confirm-gate";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { appUrl } from "@/lib/google";
import { listApiTokens } from "@/lib/api-tokens";
import { isUndoable, listAiChanges } from "@/lib/ai-changes";
import { sudoRemaining } from "@/lib/sudo";
import { revokeMcpToken, undoAiChangeAction } from "@/app/actions/settings";
import { ClaudeConnect, CopyBlock } from "@/components/claude-connect";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldGroup, SettingsHeader } from "@/components/ui/field-group";
import { FormSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "AI connections" };

const CAN = [
  "Brief you on today: follow-ups, tasks, meetings, projects, goals, money and content.",
  "Search leads and projects and read their full story, including meeting notes, decisions and files.",
  "Move leads through the pipeline, log follow-ups, meetings and decisions.",
  "Plan and complete tasks, move projects through their stages, and set goals and write reviews.",
  "Log time, draft or revise proposals and contracts, and write Darija scripts in your voice.",
];

const ACTION_LABEL: Record<string, string> = { create: "Added", update: "Changed", delete: "Deleted" };

export default function AiConnectionsPage({ searchParams }: PageProps<"/settings/claude">) {
  return (
    <>
      <SettingsHeader
        title="AI connections"
        description="Let Claude or ChatGPT work in AliOS. You choose what each may do, and can undo any change they make."
      />
      <Suspense fallback={<FormSkeleton />}>
        <AiConnections searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function AiConnections({ searchParams }: { searchParams: PageProps<"/settings/claude">["searchParams"] }) {
  const { user, scope } = await requireWorkspace();
  const by = (await searchParams).by;
  const filter = typeof by === "string" ? by : undefined;
  const [tokens, changes, remaining] = await Promise.all([listApiTokens(scope), listAiChanges(scope, { clientLabel: filter, limit: 60 }), sudoRemaining()]);
  const labels = [...new Set(tokens.map((t) => t.clientLabel ?? "Claude"))];
  const endpoint = `${appUrl()}/api/mcp`;
  const isPublic = endpoint.startsWith("https://") && !/\/\/(localhost|127\.0\.0\.1)[:/]/.test(endpoint);
  return (
    <div>
      <FieldGroup title="Connect" description="One URL for Claude and ChatGPT. Paste it, then sign in to AliOS and choose what it may do.">
        <CopyBlock label="Connector URL" value={endpoint} />
        {!isPublic && (
          <p className="rounded-lg bg-due-soft px-3 py-2.5 text-[13.5px] font-medium text-due">
            Only reachable on a public HTTPS address: set APP_URL to it.
          </p>
        )}
        <ul className="space-y-1.5 text-[13.5px] text-muted">
          <li>
            <strong className="text-ink">Claude</strong> · Settings → Connectors → Add custom connector
          </li>
          <li>
            <strong className="text-ink">ChatGPT</strong> · Settings → Apps & Connectors → Developer mode → Create (OAuth)
          </li>
        </ul>
      </FieldGroup>

      <FieldGroup title="Claude Desktop or Code" description="These use a token instead of signing in. One per device.">
        <ConfirmGate userId={user.id} remainingMs={remaining} lockedText="Needed before creating a token." className="" />
        <ClaudeConnect endpoint={endpoint} />
      </FieldGroup>

      <FieldGroup title="Active connections" description="Connectors added in Claude or ChatGPT show here too. Revoking stops that assistant right away.">
        {tokens.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line-strong px-4 py-5 text-center text-[13.5px] text-muted">Nothing connected yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
            {tokens.map((t) => (
              <li key={t.id} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{t.name}</span>
                  <span className="text-[12.5px] text-muted">
                    {t.clientLabel ?? "Claude"} · <code>{t.prefix}…</code> · can {t.scopes.join(", ")}
                  </span>
                </span>
                <span className="num text-[12.5px] text-muted">{t.lastUsedAt ? `Last used ${formatDateTime(t.lastUsedAt)}` : "Never used"}</span>
                <ConfirmDialog
                  trigger="Revoke"
                  triggerClassName="btn btn-ghost btn-sm hover:!text-late"
                  title={`Revoke “${t.name}”?`}
                  confirmLabel="Revoke"
                  action={revokeMcpToken}
                  fields={{ id: t.id }}
                >
                  The assistant using this connection stops working right away.
                </ConfirmDialog>
              </li>
            ))}
          </ul>
        )}
      </FieldGroup>

      <FieldGroup title="Changes made by AI" description="Everything an assistant added, changed or deleted, newest first. Undo puts it back as it was, unless it was changed again since.">
        {labels.length > 1 && (
          <nav aria-label="Filter by assistant" className="flex flex-wrap gap-2 text-[13px]">
            <Link href="/settings/claude" className={`btn btn-sm ${!filter ? "btn-primary" : "btn-ghost"}`}>
              All
            </Link>
            {labels.map((l) => (
              <Link key={l} href={`/settings/claude?by=${encodeURIComponent(l)}`} className={`btn btn-sm ${filter === l ? "btn-primary" : "btn-ghost"}`}>
                {l}
              </Link>
            ))}
          </nav>
        )}
        {changes.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line-strong px-4 py-5 text-center text-[13.5px] text-muted">No changes yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
            {changes.map((c) => (
              <li key={c.id} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className={`block font-medium ${c.undoneAt ? "text-muted line-through" : ""}`}>{c.summary}</span>
                  <span className="text-[12.5px] text-muted">
                    {ACTION_LABEL[c.action] ?? c.action} by {c.clientLabel} · {formatDateTime(c.createdAt)}
                    {c.undoneAt ? ` · undone ${formatDateTime(c.undoneAt)}` : ""}
                  </span>
                </span>
                {isUndoable(c) && (
                  <ActionForm action={undoAiChangeAction} successText="Undone" className="flex flex-col items-end">
                    <input type="hidden" name="id" value={c.id} />
                    <SubmitButton className="btn btn-ghost btn-sm" pendingText="Undoing…">
                      Undo
                    </SubmitButton>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
      </FieldGroup>

      <FieldGroup title="What assistants can do" description="Through the tools AliOS gives them, limited by what you allowed each connection.">
        <ul className="space-y-2 text-[14px]">
          {CAN.map((c) => (
            <li key={c} className="flex gap-2.5">
              <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
              {c}
            </li>
          ))}
        </ul>
        <p className="text-[13px] text-muted">
          In Claude, the prompts <code className="rounded bg-tint px-1.5">alios_write_proposal</code>, <code className="rounded bg-tint px-1.5">alios_write_reel_script</code> and{" "}
          <code className="rounded bg-tint px-1.5">alios_weekly_review</code> run the whole flow.
        </p>
      </FieldGroup>
    </div>
  );
}
