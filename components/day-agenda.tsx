"use client";

import { Assignee } from "./members";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Video } from "lucide-react";
import { formatTime } from "@/lib/dates";

export type AgendaMeeting = {
  id: string;
  title: string;
  startsAt: string;
  durationMin: number;
  link: string | null;
  dealId: string;
  dealTitle: string;
  /** P3.4 */
  assigneeId?: string | null;
};

/** Ticks every 30 seconds, starting from the server's clock so hydration matches. */
function useNow(initial: string) {
  const [now, setNow] = useState(() => new Date(initial).getTime());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date().getTime()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function inWords(ms: number) {
  const total = Math.max(Math.round(ms / 60_000), 0);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Today's meetings on a line, with a marker for the current time. */
export function DayAgenda({ meetings, now: serverNow }: { meetings: AgendaMeeting[]; now: string }) {
  const now = useNow(serverNow);

  if (!meetings.length) {
    return <p className="rounded-xl border border-dashed border-line-strong px-4 py-5 text-center text-[13px] text-muted">No meetings today.</p>;
  }

  const rows = meetings.map((m) => {
    const start = new Date(m.startsAt).getTime();
    const end = start + m.durationMin * 60_000;
    return { ...m, start, end, state: end <= now ? "past" : start <= now ? "live" : "next" };
  });
  const nextIndex = rows.findIndex((r) => r.state !== "past");
  const nowLine = nextIndex === -1 ? rows.length : rows[nextIndex].state === "live" ? -1 : nextIndex;

  const marker = (
    <li aria-hidden className="relative flex items-center gap-2 py-1 pl-6">
      <span className="absolute left-[5px] size-2.5 rounded-full bg-late ring-4 ring-paper" />
      <span className="num text-[12px] font-semibold text-late">{formatTime(new Date(now))}</span>
      <span className="h-px flex-1 bg-late/50" />
    </li>
  );

  return (
    <ol className="relative space-y-1 before:absolute before:top-3 before:bottom-3 before:left-[9px] before:w-px before:bg-line-strong">
      {rows.map((r, i) => (
        <MeetingRow key={r.id} row={r} now={now} first={i === nextIndex} before={i === nowLine ? marker : null} />
      ))}
      {nowLine === rows.length && marker}
    </ol>
  );
}

function MeetingRow({
  row,
  now,
  first,
  before,
}: {
  row: AgendaMeeting & { start: number; end: number; state: string };
  now: number;
  first: boolean;
  before: ReactNode;
}) {
  const past = row.state === "past";
  const live = row.state === "live";
  return (
    <>
      {before}
      <li className={`relative pl-6 ${past ? "opacity-55" : ""}`}>
        <span
          aria-hidden
          className={`absolute top-3.5 left-[5px] size-2.5 rounded-full ring-4 ring-paper ${live || first ? "bg-primary" : past ? "bg-line-strong" : "border-2 border-primary bg-paper"}`}
        />
        <div className={`rounded-xl px-3 py-2.5 ${live || first ? "bg-tint" : ""}`}>
          <div className="flex items-baseline gap-2">
            <span className="num font-display text-[15px] font-semibold text-primary">{formatTime(new Date(row.start))}</span>
            <span className="text-[12.5px] text-muted">
              {live ? <span className="font-semibold text-late">Now</span> : past ? "Done" : `in ${inWords(row.start - now)}`}
              {" · "}
              {row.durationMin} min
            </span>
          </div>
          <Link href={`/leads/${row.dealId}?tab=notes`} className="mt-0.5 block hover:text-primary">
            <Assignee id={row.assigneeId} size={20} className="mr-1.5 align-[-5px]" />
            <span className="font-semibold">{row.title}</span> <span className="text-muted">with {row.dealTitle}</span>
          </Link>
          {row.link && !past && (
            <a href={row.link} target="_blank" rel="noreferrer" className={`btn btn-sm mt-2 ${live || first ? "btn-primary" : ""}`}>
              <Video size={14} aria-hidden /> Join
            </a>
          )}
        </div>
      </li>
    </>
  );
}
