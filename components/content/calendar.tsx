"use client";

import { Assignee } from "../members";
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { schedulePiece } from "@/app/actions/content";
import { CONTENT_STATUS_LABEL, type ContentStatus } from "@/lib/content";
import { weekdayShort, formatDay, formatMonth } from "@/lib/dates";
import { monthGrid as monthDays, shiftMonth } from "@/lib/periods";
import { CloseModalContext, Modal } from "../ui/modal";
import { useToast } from "../ui/toaster";
import { NewPieceForm } from "./new-piece-form";
import { PlatformTags } from "./bits";
import type { BoardPiece } from "./board";

const dateOf = (p: BoardPiece) => (p.status === "published" ? p.publishedOn : p.scheduledFor);

const CHIP: Record<string, string> = {
  published: "bg-good-soft text-good",
  scheduled: "bg-primary text-on-primary",
};

export function ContentCalendar({
  pieces,
  month,
  today,
  newPiece,
}: {
  pieces: BoardPiece[];
  month: string;
  today: string;
  /** The new-piece form props, for "+" on a day. */
  newPiece: Omit<Parameters<typeof NewPieceForm>[0], "date">;
}) {
  const [adding, setAdding] = useState<string | null>(null);
  const [items, setDate] = useOptimistic(pieces, (state, { id, date }: { id: string; date: string | null }) =>
    state.map((p) =>
      p.id !== id
        ? p
        : p.status === "published"
          ? { ...p, publishedOn: date ?? p.publishedOn }
          : { ...p, scheduledFor: date, status: date && p.status === "edited" ? "scheduled" : !date && p.status === "scheduled" ? "edited" : p.status },
    ),
  );
  const [, start] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const toast = useToast();
  const days = monthDays(month);
  const monthName = formatMonth(month, "long", true);
  const tray = items.filter((p) => p.status !== "published" && p.status !== "idea" && !p.scheduledFor);

  const drop = (date: string | null) => {
    const id = dragging;
    setDragging(null);
    setOver(null);
    const piece = items.find((p) => p.id === id);
    if (!id || !piece || dateOf(piece) === date) return;
    const previous = dateOf(piece);
    start(async () => {
      setDate({ id, date });
      await schedulePiece(id, date);
    });
    toast({
      title: date ? `“${piece.title}” moved to ${formatDay(date)}` : `“${piece.title}” taken off the calendar`,
      action: { label: "Undo", onClick: () => schedulePiece(id, previous) },
    });
  };

  const dropProps = (key: string, date: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(key);
    },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: () => drop(date),
  });

  const chip = (p: BoardPiece) => (
    <li
      key={p.id}
      draggable
      onDragStart={() => setDragging(p.id)}
      onDragEnd={() => setDragging(null)}
      className={`rounded-md px-1.5 py-1 text-[12px] leading-tight ${CHIP[p.status] ?? "bg-tint text-ink"} ${dragging === p.id ? "opacity-40" : ""}`}
    >
      <Link href={`/content/${p.id}`} className="line-clamp-2 font-medium">
        {p.scheduledTime && p.status !== "published" && <span className="num mr-1 opacity-80">{p.scheduledTime}</span>}
        <Assignee id={p.assigneeId} size={16} className="mr-1 align-[-4px]" />
        {p.title}
        <span className="sr-only"> ({CONTENT_STATUS_LABEL[p.status as ContentStatus]})</span>
      </Link>
    </li>
  );

  return (
    <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_240px]">
      <div>
        <div className="mb-3 flex items-center gap-2">
          <h2 className="heading flex-1">{monthName}</h2>
          <Link href={`/content?view=calendar&month=${shiftMonth(month, -1)}`} className="icon-btn" aria-label="Previous month"><ChevronLeft size={18} /></Link>
          <Link href={`/content?view=calendar&month=${today.slice(0, 7)}`} className="btn btn-sm">Today</Link>
          <Link href={`/content?view=calendar&month=${shiftMonth(month, 1)}`} className="icon-btn" aria-label="Next month"><ChevronRight size={18} /></Link>
        </div>
        <div className="overflow-x-auto">
          <div className="grid min-w-[680px] grid-cols-7 overflow-hidden rounded-2xl border border-line bg-line [gap:1px]">
            {days.slice(0, 7).map((d) => (
              <div key={d} className="bg-surface px-2 py-1.5 text-[12px] font-semibold text-muted">{weekdayShort(d)}</div>
            ))}
            {days.map((date) => {
              const inMonth = date.startsWith(month);
              const onDay = items.filter((p) => dateOf(p) === date).sort((a, b) => (a.scheduledTime ?? "99").localeCompare(b.scheduledTime ?? "99"));
              return (
                <div
                  key={date}
                  {...dropProps(date, date)}
                  className={`group min-h-28 p-1.5 transition-colors ${over === date ? "bg-tint" : inMonth ? "bg-surface" : "bg-paper"}`}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <p
                      className={`num flex size-6 items-center justify-center rounded-full text-[12px] ${
                        date === today ? "bg-primary font-bold text-on-primary" : inMonth ? "font-medium" : "text-faint"
                      }`}
                    >
                      {Number(date.slice(8))}
                    </p>
                    {date >= today && (
                      <button type="button" onClick={() => setAdding(date)} aria-label={`New piece on ${formatDay(date)}`} className="icon-btn hit reveal size-6">
                        <Plus size={14} aria-hidden />
                      </button>
                    )}
                  </div>
                  <ul className="space-y-1">{onDay.map(chip)}</ul>
                </div>
              );
            })}
          </div>
        </div>
        <p className="mt-2 flex flex-wrap gap-4 text-[12.5px] text-muted">
          <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-primary" /> Scheduled</span>
          <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-good-soft ring-1 ring-good/40" /> Published</span>
          <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-tint ring-1 ring-line-strong" /> Planned, still in production</span>
        </p>
      </div>

      <Modal open={!!adding} onClose={() => setAdding(null)} title={adding ? `New piece for ${formatDay(adding)}` : "New piece"} size="lg">
        {adding && (
          <CloseModalContext value={() => setAdding(null)}>
            <NewPieceForm {...newPiece} date={adding} />
          </CloseModalContext>
        )}
      </Modal>

      <aside {...dropProps("tray", null)} className={`h-fit rounded-2xl p-3 transition-colors ${over === "tray" ? "bg-tint ring-2 ring-primary/40" : "bg-tint/60"}`}>
        <h2 className="mb-1 font-sans text-[14px] font-semibold">Not on the calendar</h2>
        <p className="mb-3 text-[12.5px] text-muted">Drag a piece onto a day. Drop it back here to unschedule.</p>
        {tray.length === 0 ? (
          <p className="py-4 text-center text-[12.5px] text-faint">Everything in production has a date.</p>
        ) : (
          <ul className="space-y-1.5">
            {tray.map((p) => (
              <li
                key={p.id}
                draggable
                onDragStart={() => setDragging(p.id)}
                onDragEnd={() => setDragging(null)}
                className={`cursor-grab rounded-lg border border-line bg-surface px-2.5 py-2 ${dragging === p.id ? "opacity-40" : ""}`}
              >
                <Link href={`/content/${p.id}`} className="block text-[13px] leading-snug font-medium">{p.title}</Link>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="text-[11.5px] text-muted">{CONTENT_STATUS_LABEL[p.status as ContentStatus]}</span>
                  <PlatformTags platforms={p.platforms} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}
