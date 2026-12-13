import Link from "next/link";
import {
  Banknote,
  CalendarClock,
  Clapperboard,
  Flag,
  Gavel,
  Milestone,
  PhoneCall,
  RefreshCw,
  Repeat,
  type LucideIcon,
} from "lucide-react";
import type { EventKind, PlanEvent } from "@/lib/data-plan";

/** Each kind has an icon and a name, so color is never the only cue. */
export const EVENT_STYLE: Record<EventKind, { label: string; icon: LucideIcon; tone: string; stripe: string }> = {
  meeting: { label: "Meeting", icon: CalendarClock, tone: "text-type-1", stripe: "border-type-1" },
  deadline: { label: "Deadline", icon: Flag, tone: "text-due", stripe: "border-due" },
  followup: { label: "Follow-up", icon: PhoneCall, tone: "text-type-2", stripe: "border-type-2" },
  milestone: { label: "Milestone", icon: Milestone, tone: "text-type-7", stripe: "border-type-7" },
  invoice: { label: "Invoice due", icon: Banknote, tone: "text-type-6", stripe: "border-type-6" },
  retainer: { label: "Retainer", icon: Repeat, tone: "text-type-6", stripe: "border-type-6" },
  renewal: { label: "Renewal", icon: RefreshCw, tone: "text-type-4", stripe: "border-type-4" },
  content: { label: "Content", icon: Clapperboard, tone: "text-type-5", stripe: "border-type-5" },
  decision: { label: "Decision", icon: Gavel, tone: "text-type-3", stripe: "border-type-3" },
};

const describe = (event: PlanEvent) => {
  const s = EVENT_STYLE[event.kind];
  return `${s.label}${event.time ? ` at ${event.time}` : ""}: ${event.title}${event.detail ? ` (${event.detail})` : ""}`;
};

/** One quiet line for a day column: icon, time, title. Tasks stay the cards. */
export function EventLine({ event }: { event: PlanEvent }) {
  const s = EVENT_STYLE[event.kind];
  const Icon = s.icon;
  const label = describe(event);
  return (
    <li>
      <Link
        href={event.href}
        title={label}
        aria-label={label}
        className="flex min-h-6 items-center gap-1.5 rounded px-1 text-[12px] leading-tight text-muted transition-colors hover:bg-tint hover:text-ink"
      >
        <Icon size={12} aria-hidden className={`shrink-0 ${s.tone}`} />
        {event.time && <span className="num shrink-0 font-semibold text-ink">{event.time}</span>}
        <span className="truncate">{event.title}</span>
      </Link>
    </li>
  );
}

/**
 * A narrow column's agenda: an icon and a count per kind, linking to the day.
 * The full titles are in the link's name and tooltip.
 */
export function EventPills({ events, href }: { events: PlanEvent[]; href: string }) {
  if (!events.length) return null;
  const byKind = new Map<EventKind, PlanEvent[]>();
  for (const e of events) byKind.set(e.kind, [...(byKind.get(e.kind) ?? []), e]);
  const label = events.map(describe).join("\n");
  return (
    <Link href={href} title={label} aria-label={`${events.length} on the agenda: ${events.map(describe).join("; ")}. Open the day`} className="flex flex-wrap gap-1 rounded-md px-0.5 py-0.5 hover:bg-tint">
      {[...byKind].map(([kind, list]) => {
        const s = EVENT_STYLE[kind];
        const Icon = s.icon;
        return (
          <span key={kind} aria-hidden className="inline-flex items-center gap-0.5 rounded bg-tint/80 px-1 text-[11.5px] leading-5 text-muted">
            <Icon size={11} className={s.tone} />
            <span className="num">{kind === "meeting" && list.length === 1 && list[0].time ? list[0].time : list.length}</span>
          </span>
        );
      })}
    </Link>
  );
}

export function EventLegend({ kinds }: { kinds: EventKind[] }) {
  if (!kinds.length) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted" aria-label="Legend">
      {kinds.map((k) => {
        const s = EVENT_STYLE[k];
        const Icon = s.icon;
        return (
          <li key={k} className="flex items-center gap-1.5">
            <Icon size={13} aria-hidden className={s.tone} /> {s.label}
          </li>
        );
      })}
    </ul>
  );
}
