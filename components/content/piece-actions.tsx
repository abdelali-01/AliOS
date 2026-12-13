"use client";

import { useState, type ReactNode } from "react";
import { BookmarkPlus, Copy, Ellipsis, LayoutTemplate, Repeat2, ThumbsDown, Timer } from "lucide-react";
import { applyTemplate, deleteTemplate, duplicatePiece, repurposePiece, restoreTemplate, saveTemplate } from "@/app/actions/content";
import { openPalette } from "../command-palette";
import { FORMATS } from "@/lib/content";
import type { ContentTemplate } from "@/lib/db/schema";
import { ActionForm, SubmitButton } from "../action-form";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../ui/menu";
import { CloseModalContext, Modal } from "../ui/modal";
import { useToast } from "../ui/toaster";
import { UndoDelete } from "../ui/undo-delete";
import { RejectDialog } from "./reject-dialog";

/** The piece's own actions: time it, copy it, turn it into another format, template it. */
export function PieceActions({
  id,
  title,
  format,
  templates,
  canReject = false,
}: {
  id: string;
  title: string;
  format: string;
  templates: ContentTemplate[];
  /** "Show pipeline data" is on and the piece isn't rejected yet. */
  canReject?: boolean;
}) {
  const [open, setOpen] = useState<"repurpose" | "template" | "templates" | "reject" | null>(null);
  const toast = useToast();

  return (
    <>
      <button type="button" onClick={() => openPalette({ start: "timer", on: { contentPieceId: id, description: title }, title })} className="btn">
        <Timer size={15} aria-hidden /> Start timer
      </button>
      <Menu label="More actions" trigger={<Ellipsis size={16} aria-hidden />} triggerClassName="icon-btn hit">
        <MenuItem onSelect={() => setOpen("repurpose")}><Repeat2 size={14} aria-hidden /> Repurpose as…</MenuItem>
        <MenuItem onSelect={() => duplicatePiece(id)}><Copy size={14} aria-hidden /> Duplicate</MenuItem>
        {canReject && <MenuItem onSelect={() => setOpen("reject")}><ThumbsDown size={14} aria-hidden /> Reject…</MenuItem>}
        <MenuSeparator />
        <MenuItem onSelect={() => setOpen("template")}><BookmarkPlus size={14} aria-hidden /> Save as template</MenuItem>
        {templates.length > 0 && (
          <>
            <MenuLabel>Apply a template</MenuLabel>
            {templates.slice(0, 8).map((t) => (
              <MenuItem
                key={t.id}
                onSelect={async () => {
                  const name = await applyTemplate(id, t.id);
                  toast({ title: `Template “${name}” applied` });
                }}
              >
                <LayoutTemplate size={14} aria-hidden /> {t.name}
              </MenuItem>
            ))}
            <MenuItem onSelect={() => setOpen("templates")}>Manage templates…</MenuItem>
          </>
        )}
      </Menu>

      <Modal open={open === "repurpose"} onClose={() => setOpen(null)} title="Repurpose as…" description="A new piece with this script, hooks and CTAs, linked to this one.">
        <Close onDone={() => setOpen(null)}>
          <ActionForm action={repurposePiece} className="space-y-4">
            <input type="hidden" name="id" value={id} />
            <fieldset>
              <legend className="label">New format</legend>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {FORMATS.map((f) => (
                  <label key={f} className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-line px-2 text-[13.5px] has-checked:border-primary has-checked:bg-tint has-checked:font-medium has-focus-visible:ring-2 has-focus-visible:ring-primary">
                    <input type="radio" name="format" value={f} defaultChecked={f === (format === "Carousel" ? "Reel" : "Carousel")} className="sr-only" />
                    {f}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex justify-end">
              <SubmitButton pendingText="Creating…">Create piece</SubmitButton>
            </div>
          </ActionForm>
        </Close>
      </Modal>

      <Modal open={open === "template"} onClose={() => setOpen(null)} title="Save as template">
        <Close onDone={() => setOpen(null)}>
          <ActionForm action={saveTemplate} successText="Template saved" className="space-y-4">
            <input type="hidden" name="pieceId" value={id} />
            <div>
              <label htmlFor="t-name" className="label">Name</label>
              <input id="t-name" name="name" required maxLength={120} placeholder="Tool tip + comment GUIDE" className="input" />
            </div>
            <fieldset className="space-y-1">
              <legend className="label">Keep</legend>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[14px]">
                <input type="radio" name="kind" value="script" defaultChecked className="size-4 accent-(--primary)" /> The script and the CTAs
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[14px]">
                <input type="radio" name="kind" value="cta_set" className="size-4 accent-(--primary)" /> Only the CTAs
              </label>
            </fieldset>
            <div className="flex justify-end">
              <SubmitButton pendingText="Saving…">Save template</SubmitButton>
            </div>
          </ActionForm>
        </Close>
      </Modal>

      {canReject && <RejectDialog piece={open === "reject" ? { id, title } : null} onClose={() => setOpen(null)} />}

      <Modal open={open === "templates"} onClose={() => setOpen(null)} title="Content templates">
        <ul>
          {templates.map((t) => (
            <li key={t.id} className="flex min-h-11 items-center gap-3 border-b border-line py-2 last:border-b-0">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{t.name}</span>
                <span className="text-[12.5px] text-muted">
                  {t.kind === "script" ? `Script${t.format ? ` · ${t.format}` : ""}` : "CTAs only"} · {t.ctas.length} CTA{t.ctas.length === 1 ? "" : "s"}
                </span>
              </span>
              <UndoDelete<ContentTemplate> label={`Delete ${t.name}`} what="Template" reveal={false} remove={() => deleteTemplate(t.id)} restore={restoreTemplate} />
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}

function Close({ onDone, children }: { onDone: () => void; children: ReactNode }) {
  return <CloseModalContext value={onDone}>{children}</CloseModalContext>;
}
