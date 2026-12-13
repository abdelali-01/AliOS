"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, History, X } from "lucide-react";
import { dismissSignal, markSignalUsed, restoreSignal } from "@/app/actions/pipeline";
import { formatDay } from "@/lib/dates";
import { Menu, MenuLabel, MenuRadioItem } from "../ui/menu";
import { Modal } from "../ui/modal";
import { useToast } from "../ui/toaster";

/** Picks an older What wins snapshot; the newest is the current one. */
export function WinsHistory({
  snapshots,
  current,
}: {
  snapshots: { id: string; windowStart: string; windowEnd: string; postsAnalyzed: number }[];
  current: string;
}) {
  const router = useRouter();
  return (
    <Menu
      label="Earlier snapshots"
      showTitle={false}
      trigger={
        <>
          <History size={14} aria-hidden /> History <ChevronDown size={14} aria-hidden />
        </>
      }
      triggerClassName="btn btn-sm"
      width="w-72"
    >
      <MenuLabel>Snapshots, newest first</MenuLabel>
      {snapshots.map((s, i) => (
        <MenuRadioItem
          key={s.id}
          checked={s.id === current}
          onSelect={() => router.push(i === 0 ? "/content?view=wins" : `/content?view=wins&snap=${s.id}`, { scroll: false })}
        >
          <span className="num">
            {formatDay(s.windowStart)} – {formatDay(s.windowEnd)}
          </span>
          <span className="num text-[12px] text-muted">{s.postsAnalyzed} posts</span>
        </MenuRadioItem>
      ))}
    </Menu>
  );
}

/** Mark used (pick the piece it became) or dismiss, each with Undo. */
export function SignalActions({ id, text, status, pieces }: { id: string; text: string; status: string; pieces: { id: string; title: string }[] }) {
  const [open, setOpen] = useState(false);
  const [pieceId, setPieceId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const short = text.length > 50 ? `${text.slice(0, 50)}…` : text;

  return (
    <div className="relative z-10 flex shrink-0 items-center gap-1.5">
      {status !== "used" && (
        <button type="button" onClick={() => setOpen(true)} className="btn btn-sm">
          <Check size={14} aria-hidden /> Mark used
        </button>
      )}
      {status === "new" && (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const before = await dismissSignal(id);
              toast({ title: "Signal dismissed", action: { label: "Undo", onClick: () => restoreSignal(id, before) } });
            })
          }
          className="btn btn-ghost btn-sm"
        >
          <X size={14} aria-hidden /> Dismiss
        </button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Mark used" description={`Which piece answers “${short}”?`}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!pieceId) return setError("Pick the piece it became.");
            start(async () => {
              const res = await markSignalUsed(id, pieceId);
              if ("error" in res) return setError(res.error ?? "Couldn't save it.");
              const title = pieces.find((p) => p.id === pieceId)?.title ?? "the piece";
              toast({ title: `Used in “${title}”`, action: { label: "Undo", onClick: () => restoreSignal(id, res.before) } });
              setOpen(false);
            });
          }}
        >
          <div>
            <label htmlFor={`used-${id}`} className="label">Piece</label>
            <select id={`used-${id}`} value={pieceId} onChange={(e) => setPieceId(e.target.value)} className="input">
              <option value="">Choose a piece…</option>
              {pieces.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </div>
          {error && <p role="alert" className="text-[13.5px] text-late">{error}</p>}
          <div className="flex justify-end">
            <button type="submit" disabled={pending} className="btn btn-primary">{pending ? "Saving…" : "Save"}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
