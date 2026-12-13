"use client";

import { useMemo, useState, useTransition } from "react";
import { BookOpen, Check } from "lucide-react";
import { addHook, chooseHook, deleteHook, restoreHook, takeBankHook } from "@/app/actions/content";
import { HOOK_STYLES, HOOK_STYLE_LABEL } from "@/lib/content";
import type { ContentHook } from "@/lib/db/schema";
import { ActionForm, SubmitButton } from "../action-form";
import { Modal } from "../ui/modal";
import { useToast } from "../ui/toaster";
import { UndoDelete } from "../ui/undo-delete";

export type BankHook = { id: string; text: string; style: string | null; pieceId: string | null; piece: string | null };

/**
 * Several ways to open the same piece. The chosen one is the script's hook;
 * the others wait as alternatives, to test or to reuse.
 */
export function HookVariants({ pieceId, hooks, bank }: { pieceId: string; hooks: ContentHook[]; bank: BankHook[] }) {
  const [pending, start] = useTransition();
  const [browsing, setBrowsing] = useState(false);
  const toast = useToast();

  return (
    <div className="space-y-3">
      {hooks.length > 0 && (
        <ul className="space-y-1.5">
          {hooks.map((h) => (
            <li key={h.id} className={`group flex items-start gap-2.5 rounded-lg border px-3 py-2 ${h.chosen ? "border-primary/50 bg-tint" : "border-line"}`}>
              <button
                type="button"
                disabled={pending || h.chosen}
                aria-pressed={h.chosen}
                aria-label={h.chosen ? "The chosen hook" : "Use this hook"}
                onClick={() =>
                  start(async () => {
                    await chooseHook(h.id);
                    toast({ title: "Hook chosen. The script uses it now" });
                  })
                }
                className={`hit mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border ${h.chosen ? "border-primary bg-primary text-on-primary" : "border-line hover:border-primary"}`}
              >
                {h.chosen && <Check size={12} aria-hidden />}
              </button>
              <p dir="auto" className={`min-w-0 flex-1 text-[14.5px] ${h.chosen ? "font-semibold" : ""}`}>{h.text}</p>
              {h.style && <span className="shrink-0 rounded-full border border-line px-2 text-[11.5px] leading-5 text-muted">{HOOK_STYLE_LABEL[h.style] ?? h.style}</span>}
              {!h.chosen && (
                <UndoDelete<ContentHook> label="Delete this hook" what="Hook" remove={() => deleteHook(h.id)} restore={(s) => restoreHook(s)} />
              )}
            </li>
          ))}
        </ul>
      )}

      <ActionForm action={addHook} successText="Hook added" resetOnSuccess className="flex flex-wrap gap-2">
        <input type="hidden" name="pieceId" value={pieceId} />
        <input name="text" dir="auto" required maxLength={500} aria-label="New hook" placeholder={hooks.length ? "Another way to open it…" : "The first line that stops the scroll…"} className="input min-w-0 flex-1 basis-60" />
        <select name="style" aria-label="Style" defaultValue="" className="input w-auto">
          <option value="">Style</option>
          {HOOK_STYLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <SubmitButton pendingText="Adding…" className="btn">Add hook</SubmitButton>
        <button
          type="button"
          onClick={() => setBrowsing(true)}
          className="btn btn-ghost"
          disabled={!bank.length}
          aria-describedby={bank.length ? undefined : "hook-bank-empty"}
          title={bank.length ? undefined : "Hooks you write on other pieces show up here"}
        >
          <BookOpen size={15} aria-hidden /> Hook bank
        </button>
        {!bank.length && <span id="hook-bank-empty" className="sr-only">Hooks you write on other pieces show up here.</span>}
      </ActionForm>

      <Modal open={browsing} onClose={() => setBrowsing(false)} title="Hook bank" description="Every hook you’ve written. Pick one to use it here." size="lg">
        {browsing && <Bank pieceId={pieceId} bank={bank} onPicked={() => setBrowsing(false)} />}
      </Modal>
    </div>
  );
}

function Bank({ pieceId, bank, onPicked }: { pieceId: string; bank: BankHook[]; onPicked: () => void }) {
  const [q, setQ] = useState("");
  const [style, setStyle] = useState("");
  const [pending, start] = useTransition();
  const toast = useToast();
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    const seen = new Set<string>();
    return bank.filter((h) => {
      const key = h.text.trim().toLowerCase();
      if (seen.has(key) || h.pieceId === pieceId) return false;
      seen.add(key);
      return (!term || key.includes(term) || h.piece?.toLowerCase().includes(term)) && (!style || h.style === style);
    });
  }, [bank, q, style, pieceId]);

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search hooks" aria-label="Search hooks" className="input" />
        <select value={style} onChange={(e) => setStyle(e.target.value)} aria-label="Style" className="input w-auto">
          <option value="">Any style</option>
          {HOOK_STYLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <ul className="max-h-[50dvh] overflow-y-auto">
        {shown.map((h) => (
          <li key={h.id} className="border-b border-line last:border-b-0">
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  await takeBankHook(pieceId, h.text, h.style);
                  toast({ title: "Hook added and chosen" });
                  onPicked();
                })
              }
              className="flex min-h-11 w-full flex-col items-start gap-0.5 px-1 py-2.5 text-left hover:bg-tint"
            >
              <span dir="auto" className="text-[14.5px] font-medium">{h.text}</span>
              <span className="text-[12.5px] text-muted">
                {[h.style && HOOK_STYLE_LABEL[h.style], h.piece ? `from “${h.piece}”` : "in the bank"].filter(Boolean).join(" · ")}
              </span>
            </button>
          </li>
        ))}
        {!shown.length && <li className="py-6 text-center text-muted">No hook matches.</li>}
      </ul>
    </div>
  );
}
