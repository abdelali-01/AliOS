"use client";

import { Assignee } from "../members";
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { CalendarDays, Eye, MoreHorizontal, SquareCheck, ThumbsDown, UserRound } from "lucide-react";
import { setContentStatus } from "@/app/actions/content";
import { CONTENT_STATUSES, CONTENT_STATUS_LABEL, compactNumber, type ContentStatus } from "@/lib/content";
import { formatDay } from "@/lib/dates";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../ui/menu";
import { useToast } from "../ui/toaster";
import { PillarTag, PlatformTags } from "./bits";
import { BulkBar } from "./bulk-bar";
import { CtaChip } from "./cta-icon";
import { RejectDialog } from "./reject-dialog";

export type BoardPiece = {
  id: string;
  title: string;
  hook: string | null;
  pillar: string | null;
  series: string | null;
  format: string;
  status: string;
  platforms: string[];
  scheduledFor: string | null;
  scheduledTime: string | null;
  publishedOn: string | null;
  coverAttachmentId: string | null;
  /** P3.4 */
  assigneeId?: string | null;
  views: number;
  leads: number;
  mainCta: { type: string; keyword: string | null } | null;
  ready: { done: number; total: number };
};

export function ContentBoard({
  pieces,
  today,
  pillars,
  series,
  pipeline = false,
}: {
  pieces: BoardPiece[];
  today: string;
  pillars: string[];
  series: string[];
  /** "Show pipeline data" is on: cards can be rejected. */
  pipeline?: boolean;
}) {
  const [items, moveOptimistic] = useOptimistic(pieces, (state, { ids, status }: { ids: string[]; status: string }) =>
    state.map((p) => (ids.includes(p.id) ? { ...p, status } : p)),
  );
  const [, startTransition] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [rejecting, setRejecting] = useState<BoardPiece | null>(null);
  const toast = useToast();
  const choosing = selecting || selected.length > 0;
  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const move = (id: string, status: ContentStatus) => {
    const piece = items.find((p) => p.id === id);
    if (!piece || piece.status === status) return;
    const previous = piece.status;
    const { publishedOn } = piece;
    startTransition(async () => {
      moveOptimistic({ ids: [id], status });
      await setContentStatus(id, status);
    });
    toast({ title: `“${piece.title}” moved to ${CONTENT_STATUS_LABEL[status]}`, action: { label: "Undo", onClick: () => setContentStatus(id, previous, publishedOn) } });
  };

  return (
    <>
      <div className="mb-3 flex justify-end">
        <button
          type="button"
          onClick={() => {
            if (choosing) {
              setSelected([]);
              setSelecting(false);
            } else setSelecting(true);
          }}
          className="btn btn-ghost btn-sm"
          aria-pressed={choosing}
        >
          <SquareCheck size={14} aria-hidden /> {choosing ? "Done selecting" : "Select"}
        </button>
      </div>
      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-6 sm:-mx-6 sm:px-6 md:mx-0 md:snap-none md:px-0">
        {CONTENT_STATUSES.map((status) => {
          // Published shows the latest ones only; the rest live in Stats.
          const all = items.filter((p) => p.status === status);
          const column = status === "published" ? all.slice(0, 8) : all;
          const columnIds = all.map((p) => p.id);
          const allIn = columnIds.length > 0 && columnIds.every((id) => selected.includes(id));
          return (
            <section
              key={status}
              aria-label={`${CONTENT_STATUS_LABEL[status]}, ${all.length}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(status);
              }}
              onDragLeave={() => setOver((o) => (o === status ? null : o))}
              onDrop={() => {
                if (dragging) move(dragging, status);
                setDragging(null);
                setOver(null);
              }}
              className={`flex w-[78vw] max-w-64 shrink-0 snap-start flex-col rounded-2xl p-2 transition-colors sm:w-56 xl:w-auto xl:max-w-none xl:min-w-44 xl:flex-1 ${
                over === status ? "bg-tint ring-2 ring-primary/40" : "bg-tint/60"
              }`}
            >
              <h2 className="flex items-center justify-between gap-2 px-2 pt-1.5 pb-3 font-sans text-[14px] font-semibold">
                {choosing && columnIds.length > 0 ? (
                  <label className="flex min-h-8 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={allIn}
                      onChange={() => setSelected((cur) => (allIn ? cur.filter((id) => !columnIds.includes(id)) : [...new Set([...cur, ...columnIds])]))}
                      className="size-4 accent-(--primary)"
                      aria-label={`Select every piece in ${CONTENT_STATUS_LABEL[status]}`}
                    />
                    {CONTENT_STATUS_LABEL[status]}
                  </label>
                ) : (
                  CONTENT_STATUS_LABEL[status]
                )}
                <span className="num rounded-full bg-surface px-2 text-[12px] font-semibold text-muted">{all.length}</span>
              </h2>
              <ul className="flex min-h-28 flex-col gap-2">
                {column.map((p) => {
                  const date = p.status === "published" ? p.publishedOn : p.scheduledFor;
                  const late = p.status !== "published" && p.scheduledFor && p.scheduledFor < today;
                  const isSelected = selected.includes(p.id);
                  return (
                    <li
                      key={p.id}
                      draggable={!choosing}
                      onDragStart={() => setDragging(p.id)}
                      onDragEnd={() => setDragging(null)}
                      className={`group relative overflow-hidden rounded-xl border bg-surface transition-[border-color,opacity] hover:border-primary/40 ${
                        isSelected ? "border-primary ring-2 ring-primary/30" : "border-line"
                      } ${dragging === p.id ? "opacity-40" : ""}`}
                    >
                      {p.coverAttachmentId && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/api/files/${p.coverAttachmentId}?v=thumb`} alt="" loading="lazy" className="aspect-[16/7] w-full object-cover" />
                      )}
                      <div className="p-3">
                        <div className="flex items-start gap-1.5">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggle(p.id)}
                            aria-label={`Select ${p.title}`}
                            className={`relative z-20 mt-0.5 size-4 shrink-0 accent-(--primary) ${choosing ? "" : "reveal max-md:hidden"}`}
                          />
                          {choosing ? (
                            <button
                              type="button"
                              onClick={() => toggle(p.id)}
                              className="min-w-0 flex-1 text-left text-[13.5px] leading-snug font-semibold after:absolute after:inset-0 after:content-['']"
                            >
                              <Assignee id={p.assigneeId} size={18} className="mr-1.5 align-[-4px]" />
                              {p.title}
                            </button>
                          ) : (
                            <Link href={`/content/${p.id}`} className="min-w-0 flex-1 text-[13.5px] leading-snug font-semibold after:absolute after:inset-0 after:content-['']">
                              {p.title}
                            </Link>
                          )}
                          {!choosing && (
                            <div className="relative z-10 -mt-1.5 -mr-1.5">
                              <Menu label={`Move ${p.title}`} trigger={<MoreHorizontal size={16} />} triggerClassName="icon-btn hit size-8 reveal" width="w-48">
                                <MenuLabel>Move to</MenuLabel>
                                {CONTENT_STATUSES.filter((s) => s !== status).map((s) => (
                                  <MenuItem key={s} onSelect={() => move(p.id, s)}>{CONTENT_STATUS_LABEL[s]}</MenuItem>
                                ))}
                                {pipeline && (
                                  <>
                                    <MenuSeparator />
                                    <MenuItem onSelect={() => setRejecting(p)}>
                                      <ThumbsDown size={14} aria-hidden /> Reject…
                                    </MenuItem>
                                  </>
                                )}
                              </Menu>
                            </div>
                          )}
                        </div>
                        {p.hook && <p dir="auto" className="mt-1 line-clamp-2 text-[12.5px] text-muted italic">“{p.hook}”</p>}
                        {(p.mainCta || p.series) && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {p.mainCta && <CtaChip type={p.mainCta.type} keyword={p.mainCta.keyword} />}
                            {p.series && <span className="truncate text-[11.5px] text-muted">#{p.series}</span>}
                          </div>
                        )}
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[12px]">
                          <span className="rounded bg-sunken px-1 text-[10.5px] leading-4 font-semibold text-muted">{p.format}</span>
                          <PlatformTags platforms={p.platforms} />
                          <PillarTag pillar={p.pillar} />
                          {date && (
                            <span className={`num ml-auto inline-flex items-center gap-1 ${late ? "font-semibold text-late" : "text-muted"}`}>
                              <CalendarDays size={12} aria-hidden /> {formatDay(date)}
                              {p.status !== "published" && p.scheduledTime && ` · ${p.scheduledTime}`}
                            </span>
                          )}
                        </div>
                        {p.status !== "idea" && p.status !== "published" && (
                          <div className="mt-2.5 flex items-center gap-2">
                            <span aria-hidden className="h-1 flex-1 rounded-full bg-tint">
                              <span
                                className={`block h-full rounded-full ${p.ready.done === p.ready.total ? "bg-good" : "bg-primary"}`}
                                style={{ width: `${(p.ready.done / Math.max(1, p.ready.total)) * 100}%` }}
                              />
                            </span>
                            <span className="num text-[11px] text-faint">
                              {p.ready.done}/{p.ready.total}
                              <span className="sr-only"> ready to post</span>
                            </span>
                          </div>
                        )}
                        {p.status === "published" && (p.views > 0 || p.leads > 0) && (
                          <p className="mt-2 flex gap-3 text-[12px] text-muted">
                            <span className="num inline-flex items-center gap-1"><Eye size={12} aria-hidden /> {compactNumber(p.views)}</span>
                            {p.leads > 0 && (
                              <span className="num inline-flex items-center gap-1 font-semibold text-good">
                                <UserRound size={12} aria-hidden /> {p.leads} {p.leads === 1 ? "lead" : "leads"}
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
                {all.length > column.length && (
                  <li className="px-2 text-[12.5px] text-muted">
                    +{all.length - column.length} more in <Link href="/content?view=stats" className="link">Stats</Link>
                  </li>
                )}
                {all.length === 0 && (
                  <li className="flex flex-1 items-center justify-center rounded-xl border-2 border-dashed border-line-strong/70 px-3 py-6 text-center text-[12.5px] text-faint">
                    Drop here
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>
      {selected.length > 0 && (
        <BulkBar
          ids={selected}
          pillars={pillars}
          series={series}
          onMoved={(status) => moveOptimistic({ ids: selected, status })}
          onClear={() => {
            setSelected([]);
            setSelecting(false);
          }}
        />
      )}
      {pipeline && <RejectDialog piece={rejecting} onClose={() => setRejecting(null)} onRejected={(id) => moveOptimistic({ ids: [id], status: "rejected" })} />}
    </>
  );
}

/** Six stations for one piece; click to move it. Scheduling with things missing says what, without blocking. */
export function ContentStatusRail({ id, status, publishedOn, missing = [] }: { id: string; status: string; publishedOn: string | null; missing?: string[] }) {
  const [current, setCurrent] = useOptimistic(status);
  const [pending, start] = useTransition();
  const toast = useToast();
  const index = CONTENT_STATUSES.indexOf(current as ContentStatus);
  return (
    <ol data-rail className="flex overflow-x-auto pt-1 pb-1 [scrollbar-width:none]" aria-label="Production stage" aria-busy={pending}>
      {CONTENT_STATUSES.map((s, i) => {
        const reached = i <= index;
        const isCurrent = s === current;
        return (
          <li key={s} className="relative flex min-w-20 flex-1 flex-col items-center">
            {i > 0 && <span aria-hidden className={`absolute top-[11px] right-1/2 h-[3px] w-full rounded-full ${reached ? "bg-primary" : "bg-line-strong"}`} />}
            <button
              type="button"
              disabled={isCurrent || pending}
              aria-current={isCurrent ? "step" : undefined}
              aria-label={`${CONTENT_STATUS_LABEL[s]}${isCurrent ? " (current)" : ""}`}
              onClick={() =>
                start(async () => {
                  const previous = current as ContentStatus;
                  setCurrent(s);
                  await setContentStatus(id, s);
                  const warn = (s === "scheduled" || s === "published") && missing.length > 0;
                  toast({
                    title: warn ? `Moved to ${CONTENT_STATUS_LABEL[s]}. Still missing: ${missing.join(", ")}` : `Moved to ${CONTENT_STATUS_LABEL[s]}`,
                    action: { label: "Undo", onClick: () => setContentStatus(id, previous, publishedOn) },
                  });
                })
              }
              className={`relative z-10 size-[25px] cursor-pointer rounded-full border-[3px] transition-transform disabled:cursor-default ${
                isCurrent ? "border-primary bg-surface ring-4 ring-primary/15" : reached ? "border-primary bg-primary hover:scale-110" : "border-line-strong bg-surface hover:scale-110 hover:border-primary"
              }`}
            >
              {isCurrent && <span className="station-dot mx-auto block size-[8px] rounded-full bg-primary" />}
            </button>
            <span className={`mt-1.5 text-[12px] ${isCurrent ? "font-semibold" : reached ? "text-muted" : "text-faint"}`}>{CONTENT_STATUS_LABEL[s]}</span>
          </li>
        );
      })}
    </ol>
  );
}
