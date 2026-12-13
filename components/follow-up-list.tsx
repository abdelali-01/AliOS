"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { AlarmClock, Check, CalendarPlus } from "lucide-react";
import { addDays, todayISO } from "@/lib/dates";
import { rescheduleFollowUpAction, scheduleFollowUpAction } from "@/app/actions/follow-ups";
import { CompleteFollowUpSheet, type PlannedFollowUp } from "./follow-up-sheet";
import { SwipeRow } from "./ui/swipe-row";
import { Pill } from "./ui/pill";
import { useToast } from "./ui/toaster";
import { EmptyState } from "./ui/empty-state";

export type FollowUpRow = {
  /** Unique per row: a planned follow-up's id, or the lead's for one gone quiet. */
  key: string;
  lead: { id: string; title: string; stage: string };
  /** Contact and stage, already joined. */
  meta: string;
  /** "Late, 2 days ago · WhatsApp", "Quiet for 6 days"… */
  reason: string;
  /** What was planned to say. */
  plan: string | null;
  late: boolean;
  /** The planned one to tick done; null for a lead that's only gone quiet. */
  followUp: PlannedFollowUp | null;
};

/**
 * Leads waiting on you. Tap the check (or swipe right) to say how it went and
 * book the next; swipe left to push a planned one to tomorrow.
 */
export function FollowUpList({ rows }: { rows: FollowUpRow[] }) {
  const [items, drop] = useOptimistic(rows, (state, key: string) => state.filter((r) => r.key !== key));
  const [, start] = useTransition();
  const [completing, setCompleting] = useState<FollowUpRow | null>(null);
  const toast = useToast();

  if (!items.length) {
    return <EmptyState compact title="Nobody is waiting on you." />;
  }

  const later = (r: FollowUpRow) =>
    start(async () => {
      drop(r.key);
      const tomorrow = addDays(todayISO(), 1);
      const res = r.followUp ? await rescheduleFollowUpAction(r.followUp.id, tomorrow) : await scheduleFollowUpAction(r.lead.id, { dueOn: tomorrow });
      toast("error" in res ? { title: res.error, tone: "error" } : { title: `${r.lead.title}: moved to tomorrow.` });
    });

  return (
    <>
      <ul className="-mx-4 sm:mx-0">
        {items.map((r) => (
          <li key={r.key} className="border-b border-line last:border-b-0">
            <SwipeRow
              start={{ label: "Done", icon: Check, tone: "good", run: () => setCompleting(r) }}
              end={{ label: "Tomorrow", icon: AlarmClock, tone: "due", run: () => later(r) }}
            >
              <div className="flex items-start gap-3 px-4 py-3 sm:px-0">
                <button
                  type="button"
                  onClick={() => setCompleting(r)}
                  aria-label={`Followed up with ${r.lead.title}`}
                  className={`mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full border-2 transition-[background-color,scale] active:scale-90 ${
                    r.late ? "border-late text-late hover:bg-late-soft" : "border-line-strong text-muted hover:bg-tint"
                  }`}
                >
                  <Check size={18} aria-hidden />
                </button>
                <div className="min-w-0 flex-1">
                  <Link href={`/leads/${r.lead.id}`} className="font-semibold hover:text-primary">{r.lead.title}</Link>
                  {r.meta && <p className="truncate text-[13px] text-muted">{r.meta}</p>}
                  {r.plan && <p className="mt-0.5 line-clamp-2 text-[13px]">{r.plan}</p>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <Pill tone={r.late ? "late" : "due"}>{r.reason}</Pill>
                    <button type="button" onClick={() => later(r)} className="link inline-flex min-h-8 items-center gap-1 text-[12.5px] max-sm:hidden">
                      {r.followUp ? <AlarmClock size={13} aria-hidden /> : <CalendarPlus size={13} aria-hidden />} Tomorrow
                    </button>
                  </div>
                </div>
              </div>
            </SwipeRow>
          </li>
        ))}
      </ul>
      {completing && (
        <CompleteFollowUpSheet
          open
          onClose={() => setCompleting(null)}
          lead={completing.lead}
          followUp={completing.followUp}
          onDone={() => start(() => drop(completing.key))}
        />
      )}
    </>
  );
}
