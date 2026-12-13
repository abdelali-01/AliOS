"use client";

import { useRef, useState, useTransition } from "react";
import { ArrowRightLeft, Hash, Tag, Trash2, X } from "lucide-react";
import { bulkDelete, bulkSetField, bulkSetStatus, restoreField, restoreStatuses } from "@/app/actions/content";
import { CONTENT_STATUSES, CONTENT_STATUS_LABEL, type ContentStatus } from "@/lib/content";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../ui/menu";
import { Modal } from "../ui/modal";
import { useToast } from "../ui/toaster";

/** Acts on the selected pieces: move, set pillar or series, delete. Pinned above the phone tabs. */
export function BulkBar({
  ids,
  pillars,
  series,
  onMoved,
  onClear,
}: {
  ids: string[];
  pillars: string[];
  series: string[];
  onMoved: (status: ContentStatus) => void;
  onClear: () => void;
}) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const dialog = useRef<HTMLDialogElement>(null);
  const [naming, setNaming] = useState(false);
  const n = ids.length;
  const what = `${n} ${n === 1 ? "piece" : "pieces"}`;

  const setField = async (field: "pillar" | "series", value: string) => {
    const before = await bulkSetField(ids, field, value);
    toast({
      title: value ? `${what} set to “${value}”` : `${field === "pillar" ? "Pillar" : "Series"} cleared on ${what}`,
      action: { label: "Undo", onClick: () => restoreField(field, before) },
    });
  };

  return (
    <div role="toolbar" aria-label={`${what} selected`} className="fixed inset-x-0 bottom-(--tabs-h) z-30 flex justify-center px-3 pb-3 md:bottom-4">
      <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-line bg-surface px-2 py-1.5 shadow-lg [scrollbar-width:none]">
        <span className="num shrink-0 px-2 text-[13.5px] font-semibold">{n} selected</span>
        <Menu label="Move to" side="top" align="start" showTitle={false} trigger={<><ArrowRightLeft size={14} aria-hidden /> Move</>} triggerClassName="btn btn-ghost btn-sm shrink-0">
          {CONTENT_STATUSES.map((s) => (
            <MenuItem
              key={s}
              onSelect={async () => {
                onMoved(s);
                const before = await bulkSetStatus(ids, s);
                toast({ title: `${what} moved to ${CONTENT_STATUS_LABEL[s]}`, action: { label: "Undo", onClick: () => restoreStatuses(before) } });
              }}
            >
              {CONTENT_STATUS_LABEL[s]}
            </MenuItem>
          ))}
        </Menu>
        <Menu label="Pillar" side="top" align="start" showTitle={false} trigger={<><Tag size={14} aria-hidden /> Pillar</>} triggerClassName="btn btn-ghost btn-sm shrink-0">
          <MenuLabel>Set the pillar</MenuLabel>
          {pillars.map((p) => <MenuItem key={p} onSelect={() => setField("pillar", p)}>{p}</MenuItem>)}
          <MenuSeparator />
          <MenuItem onSelect={() => setField("pillar", "")}>No pillar</MenuItem>
        </Menu>
        <Menu label="Series" side="top" align="start" showTitle={false} trigger={<><Hash size={14} aria-hidden /> Series</>} triggerClassName="btn btn-ghost btn-sm shrink-0">
          <MenuLabel>Add to a series</MenuLabel>
          {series.map((s) => <MenuItem key={s} onSelect={() => setField("series", s)}>{s}</MenuItem>)}
          <MenuItem onSelect={() => setNaming(true)}>New series…</MenuItem>
          <MenuSeparator />
          <MenuItem onSelect={() => setField("series", "")}>No series</MenuItem>
        </Menu>
        <button type="button" onClick={() => dialog.current?.showModal()} className="btn btn-ghost btn-sm shrink-0 text-late">
          <Trash2 size={14} aria-hidden /> Delete
        </button>
        <button type="button" onClick={onClear} aria-label="Clear the selection" className="icon-btn hit shrink-0">
          <X size={16} aria-hidden />
        </button>
      </div>

      <Modal open={naming} onClose={() => setNaming(false)} title="New series">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
            if (!name) return;
            start(async () => {
              await setField("series", name);
              setNaming(false);
            });
          }}
        >
          <div>
            <label htmlFor="bulk-series" className="label">Name</label>
            <input id="bulk-series" name="name" required maxLength={80} placeholder="Next.js tips" className="input" autoFocus />
          </div>
          <div className="flex justify-end">
            <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : `Add ${what}`}</button>
          </div>
        </form>
      </Modal>

      <dialog ref={dialog} className="dialog" aria-labelledby="bulk-del-h" onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
        <div className="p-6">
          <h2 id="bulk-del-h" className="heading mb-2">Delete {what}?</h2>
          <p className="mb-6 text-muted">Their scripts, CTAs, files and stats are deleted too. Leads that came from them keep their history.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => dialog.current?.close()} autoFocus>Cancel</button>
            <button
              type="button"
              disabled={pending}
              className="btn btn-solid-danger"
              onClick={() =>
                start(async () => {
                  const count = await bulkDelete(ids);
                  dialog.current?.close();
                  onClear();
                  toast({ title: `${count} ${count === 1 ? "piece" : "pieces"} deleted` });
                })
              }
            >
              {pending ? "Deleting…" : `Delete ${what}`}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
