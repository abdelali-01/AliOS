import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Segmented } from "./ui/segmented";
import { PERIOD_LABEL, periodName, periodRange, periodTitle, stepPeriod, type Span } from "@/lib/periods";

/**
 * The header row shared by Plan and Focus: the page title, ‹ › through the
 * periods, the period's name, a way back to today, an action, and the view switch.
 */
export function PeriodNav<V extends Span>({
  title,
  views,
  view,
  date,
  today,
  base,
  extra,
  action,
}: {
  title: string;
  views: readonly V[];
  view: V;
  date: string;
  today: string;
  /** "/plan", "/focus" */
  base: string;
  /** Next to the period's name, e.g. "Plan tomorrow". */
  extra?: ReactNode;
  /** The page's main action, before the view switch. */
  action?: ReactNode;
}) {
  const href = (v: V, d: string) => `${base}?view=${v}&date=${d}`;
  const { from, to } = periodRange(view, date);
  const isNow = today >= from && today <= to;
  const unit = PERIOD_LABEL[view].toLowerCase();

  return (
    <header className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <h1 className="title mr-2">{title}</h1>
        <Link href={href(view, stepPeriod(view, date, -1))} aria-label={`Previous ${unit}`} className="icon-btn">
          <ChevronLeft size={18} aria-hidden />
        </Link>
        <Link href={href(view, stepPeriod(view, date, 1))} aria-label={`Next ${unit}`} className="icon-btn">
          <ChevronRight size={18} aria-hidden />
        </Link>
        <h2 className="heading ml-1 truncate text-pretty">
          {periodTitle(view, date, today)}
          {view === "week" && <span className="ml-2 text-[14px] font-normal text-muted">{periodName("week", date)}</span>}
        </h2>
        {!isNow && (
          <Link href={href(view, today)} className="btn btn-ghost btn-sm ml-1">Back to now</Link>
        )}
        {extra}
      </div>
      <div className="flex items-center gap-2">
        {action}
        <Segmented
          label={`${title} view`}
          items={views.map((v) => ({ href: href(v, isNow && v !== view ? today : date), label: PERIOD_LABEL[v], current: v === view }))}
        />
      </div>
    </header>
  );
}
