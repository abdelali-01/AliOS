"use client";

import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, BarChart3, CircleCheck, CircleDashed, Ellipsis, Gift, GripVertical, Pencil, Plus, Star, TriangleAlert } from "lucide-react";
import { deleteCta, moveCta, reorderCtas, restoreCta, saveCtaCounts, setFlowReady, setPrimaryCta } from "@/app/actions/content";
import { DM_CTA_TYPES, TRIGGER_TOOLS, compactNumber, ctaType } from "@/lib/content";
import type { PieceCta } from "@/lib/data-content";
import type { ContentCta } from "@/lib/db/schema";
import { ActionForm, SubmitButton } from "../action-form";
import { CopyButton } from "../ui/copy-button";
import { EmptyState } from "../ui/empty-state";
import { Menu, MenuItem, MenuSeparator } from "../ui/menu";
import { CloseModalContext, Modal } from "../ui/modal";
import { useToast } from "../ui/toaster";
import { UndoDelete } from "../ui/undo-delete";
import { CtaForm, type PieceOption, type ResourceOption } from "./cta-form";
import { CtaIcon } from "./cta-icon";

/** What still needs doing before the CTAs work, worst first. */
export function ctaWarnings(ctas: PieceCta[]) {
  const out: string[] = [];
  if (!ctas.length) out.push("No call to action yet: the post asks for nothing.");
  for (const c of ctas) {
    if (!DM_CTA_TYPES.includes(c.type)) continue;
    const name = c.keyword ? `“${c.keyword}”` : ctaType(c.type).label;
    if (!c.resourceId && !c.dmReply) out.push(`${name}: nothing to send back. Pick a lead magnet or write the DM reply.`);
    if (!c.flowReady) out.push(`${name}: the automation isn’t marked as set up.`);
  }
  const words = ctas.map((c) => c.keyword?.toLowerCase()).filter(Boolean);
  if (new Set(words).size < words.length) out.push("Two CTAs use the same keyword.");
  return out;
}

export function CtaList({
  pieceId,
  ctas,
  resources,
  pieces,
}: {
  pieceId: string;
  ctas: PieceCta[];
  resources: ResourceOption[];
  pieces: PieceOption[];
}) {
  const [order, setOrder] = useOptimistic(ctas, (_cur, next: PieceCta[]) => next);
  const [, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PieceCta | null>(null);
  const [counting, setCounting] = useState<PieceCta | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const toast = useToast();
  const warnings = ctaWarnings(ctas);

  const drop = (targetId: string) => {
    if (!dragged || dragged === targetId) return;
    const ids = order.map((c) => c.id).filter((id) => id !== dragged);
    ids.splice(ids.indexOf(targetId), 0, dragged);
    const next = ids.map((id) => order.find((c) => c.id === id)!);
    start(async () => {
      setOrder(next);
      await reorderCtas(pieceId, ids);
      toast({ title: "Order saved" });
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13.5px] text-muted">
          What the post asks for, in the order you say it. The main one shows on the board.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
          <Plus size={15} aria-hidden /> New call to action
        </button>
      </div>

      {warnings.length > 0 && ctas.length > 0 && (
        <ul className="space-y-1 rounded-xl bg-due-soft px-3.5 py-2.5 text-[13.5px] text-due">
          {warnings.map((w) => (
            <li key={w} className="flex gap-2">
              <TriangleAlert size={15} aria-hidden className="mt-0.5 shrink-0" /> {w}
            </li>
          ))}
        </ul>
      )}

      {order.length === 0 ? (
        <EmptyState scene="documents"
          title="Ask for one thing"
          action={
            <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
              <Plus size={15} aria-hidden /> New call to action
            </button>
          }
        >
          Comment a keyword for a guide, follow for part 2, save it for later. Add as many as the post needs.
        </EmptyState>
      ) : (
        <ol className="space-y-2.5">
          {order.map((c, i) => (
            <li
              key={c.id}
              draggable
              onDragStart={(e) => {
                setDragged(c.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragEnd={() => setDragged(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                drop(c.id);
              }}
              className={`group relative rounded-xl border bg-surface p-3.5 transition-colors ${c.isPrimary ? "border-primary/50" : "border-line"} ${dragged === c.id ? "opacity-50" : ""}`}
            >
              <CtaCard
                cta={c}
                first={i === 0}
                last={i === order.length - 1}
                onEdit={() => setEditing(c)}
                onCount={() => setCounting(c)}
              />
            </li>
          ))}
        </ol>
      )}

      <Modal open={adding} onClose={() => setAdding(false)} title="New call to action" size="lg">
        {adding && <CloseOnSave onDone={() => setAdding(false)}><CtaForm pieceId={pieceId} resources={resources} pieces={pieces} isFirst={!ctas.length} /></CloseOnSave>}
      </Modal>
      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit call to action" size="lg">
        {editing && <CloseOnSave onDone={() => setEditing(null)}><CtaForm pieceId={pieceId} cta={editing} resources={resources} pieces={pieces} isFirst={false} /></CloseOnSave>}
      </Modal>
      <Modal open={!!counting} onClose={() => setCounting(null)} title="Log results" description="From Zamili or your DMs. The leads come from “Came from” on each lead.">
        {counting && <CloseOnSave onDone={() => setCounting(null)}><CountsForm cta={counting} /></CloseOnSave>}
      </Modal>
    </div>
  );
}

/** Closes a Modal once the form inside saves, like ModalButton does. */
function CloseOnSave({ onDone, children }: { onDone: () => void; children: ReactNode }) {
  return <CloseModalContext value={onDone}>{children}</CloseModalContext>;
}

function CtaCard({
  cta,
  first,
  last,
  onEdit,
  onCount,
}: {
  cta: PieceCta;
  first: boolean;
  last: boolean;
  onEdit: () => void;
  onCount: () => void;
}) {
  const t = ctaType(cta.type);
  const [pending, start] = useTransition();
  const toast = useToast();
  const viaDm = DM_CTA_TYPES.includes(cta.type);
  const counts = cta.counts ?? {};
  const tally = [
    ["comments", "comments"],
    ["dms", "DMs"],
    ["clicks", "clicks"],
    ["follows", "follows"],
  ].filter(([k]) => counts[k as keyof typeof counts]);

  return (
    <div className="flex gap-3">
      <span aria-hidden className="mt-1 hidden cursor-grab text-faint group-hover:text-muted sm:block">
        <GripVertical size={16} />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-tint text-primary">
            <CtaIcon type={cta.type} />
          </span>
          <span className="font-display text-[15px] font-semibold">{t.label}</span>
          {cta.keyword && (
            <span className="inline-flex items-center gap-0.5 rounded-md bg-primary px-2 py-0.5 text-[13px] font-bold tracking-wide text-on-primary">
              {cta.keyword}
            </span>
          )}
          {cta.isPrimary && (
            <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-primary">
              <Star size={13} aria-hidden className="fill-current" /> Main
            </span>
          )}
          <span className="flex-1" />
          {viaDm && (
            <button
              type="button"
              disabled={pending}
              aria-pressed={cta.flowReady}
              onClick={() =>
                start(async () => {
                  const was = cta.flowReady;
                  await setFlowReady(cta.id, !was);
                  toast({ title: was ? "Automation marked as not set up" : "Automation marked as set up", action: { label: "Undo", onClick: () => setFlowReady(cta.id, was) } });
                })
              }
              className={`inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-medium pointer-coarse:min-h-11 ${cta.flowReady ? "bg-good-soft text-good" : "bg-due-soft text-due"}`}
            >
              {cta.flowReady ? <CircleCheck size={13} aria-hidden /> : <CircleDashed size={13} aria-hidden />}
              {cta.flowReady ? "Flow ready" : "Flow not set up"}
              {cta.triggerTool && <span className="font-normal opacity-80">· {TRIGGER_TOOLS.find(([v]) => v === cta.triggerTool)?.[1]}</span>}
            </button>
          )}
          <Menu label={`Actions for ${t.label}`} trigger={<Ellipsis size={16} aria-hidden />} triggerClassName="icon-btn hit">
            <MenuItem onSelect={onEdit}><Pencil size={14} aria-hidden /> Edit</MenuItem>
            {!cta.isPrimary && (
              <MenuItem
                onSelect={async () => {
                  await setPrimaryCta(cta.id);
                  toast({ title: "Main call to action changed" });
                }}
              >
                <Star size={14} aria-hidden /> Make it the main one
              </MenuItem>
            )}
            <MenuItem onSelect={onCount}><BarChart3 size={14} aria-hidden /> Log results</MenuItem>
            <MenuSeparator />
            <MenuItem disabled={first} onSelect={async () => { await moveCta(cta.id, -1); toast({ title: "Moved up" }); }}>
              <ArrowUp size={14} aria-hidden /> Move up
            </MenuItem>
            <MenuItem disabled={last} onSelect={async () => { await moveCta(cta.id, 1); toast({ title: "Moved down" }); }}>
              <ArrowDown size={14} aria-hidden /> Move down
            </MenuItem>
          </Menu>
          <UndoDelete<ContentCta>
            label={`Delete ${t.label}`}
            what="Call to action"
            reveal={false}
            remove={() => deleteCta(cta.id)}
            restore={(s) => restoreCta(s)}
          />
        </div>

        {cta.spoken ? (
          <p dir="auto" className="text-[14.5px] leading-relaxed">“{cta.spoken}”</p>
        ) : (
          <button type="button" onClick={onEdit} className="link text-[13.5px]">Write what you say on camera</button>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-muted">
          {cta.resource && (
            <span className="inline-flex items-center gap-1.5">
              <Gift size={14} aria-hidden className="text-primary" />
              <Link href="/content?view=magnets" className="font-medium text-ink hover:text-primary">{cta.resource.title}</Link>
            </span>
          )}
          {cta.targetUrl && (
            <a href={cta.targetUrl} target="_blank" rel="noreferrer" className="max-w-64 truncate hover:text-primary">{cta.targetUrl.replace(/^https?:\/\//, "")}</a>
          )}
          {cta.onScreen && <span dir="auto">On screen: <span className="text-ink">{cta.onScreen}</span></span>}
          {tally.length > 0 && (
            <button type="button" onClick={onCount} className="num hover:text-primary">
              {tally.map(([k, l]) => `${compactNumber(counts[k as keyof typeof counts] ?? 0)} ${l}`).join(" · ")}
            </button>
          )}
        </div>

        {(cta.dmReply || cta.keyword || cta.inCaption) && (
          <div className="flex flex-wrap gap-1">
            {cta.keyword && <CopyButton value={cta.keyword} label="Copy keyword" />}
            {cta.dmReply && <CopyButton value={cta.dmReply} label="Copy DM reply" />}
            {cta.inCaption && <CopyButton value={cta.inCaption} label="Copy caption line" />}
          </div>
        )}
      </div>
    </div>
  );
}

function CountsForm({ cta }: { cta: PieceCta }) {
  const c = cta.counts ?? {};
  const fields = [
    ["comments", "Comments"],
    ["dms", "DMs sent"],
    ["clicks", "Link clicks"],
    ["follows", "Follows"],
  ] as const;
  return (
    <ActionForm action={saveCtaCounts} successText="Results saved" className="space-y-4">
      <input type="hidden" name="id" value={cta.id} />
      <div className="grid grid-cols-2 gap-3">
        {fields.map(([k, l]) => (
          <div key={k}>
            <label htmlFor={`count-${k}`} className="label">{l}</label>
            <input id={`count-${k}`} name={k} inputMode="numeric" defaultValue={c[k] ? String(c[k]) : ""} className="input num" />
          </div>
        ))}
      </div>
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">Save</SubmitButton>
      </div>
    </ActionForm>
  );
}
