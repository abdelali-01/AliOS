"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { daysBetween, formatDateTime, relativeDay } from "@/lib/dates";
import { CHANNEL_LABEL, OUTCOME_LABEL, OUTCOME_TONE, type FollowUpChannel, type FollowUpOutcome } from "@/lib/follow-ups";
import { removeFollowUpAction } from "@/app/actions/follow-ups";
import { CompleteFollowUpSheet, ScheduleFollowUpSheet, type PlannedFollowUp } from "./follow-up-sheet";
import { Pill } from "./ui/pill";
import { actionTile } from "./clients/contact-chips";

export type DoneFollowUp = { id: string; doneAt: Date; channel: string; outcome: string | null; feedback: string | null };

/**
 * A lead's follow-ups: the planned ones (late in red) each with a big check,
 * a way to plan another, and the history of how each one went.
 */
export function FollowUpsCard({
  lead,
  open,
  done,
  today,
  lastContactAt,
}: {
  lead: { id: string; title: string; stage: string };
  open: PlannedFollowUp[];
  done: DoneFollowUp[];
  today: string;
  lastContactAt: Date | null;
}) {
  const [items, drop] = useOptimistic(open, (state, id: string) => state.filter((f) => f.id !== id));
  const [, start] = useTransition();
  const [completing, setCompleting] = useState<PlannedFollowUp | "adhoc" | null>(null);
  const [planning, setPlanning] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const history = showAll ? done : done.slice(0, 3);

  return (
    <section aria-labelledby="fu-h" className="rounded-xl bg-tint p-3.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 id="fu-h" className="text-[13px] font-medium text-muted">Follow-ups</h3>
        <button type="button" onClick={() => setPlanning(true)} className="btn btn-sm btn-ghost -mr-2">
          <Plus size={14} aria-hidden /> Plan
        </button>
      </div>

      {items.length === 0 ? (
        <p className="text-[14px] font-semibold">Nothing planned</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((f) => {
            const days = daysBetween(today, f.dueOn);
            return (
              <li key={f.id} className="group flex items-center gap-2.5 rounded-lg bg-surface p-2 pr-1">
                <button
                  type="button"
                  onClick={() => setCompleting(f)}
                  aria-label={`Mark the follow-up ${relativeDay(f.dueOn, today)} done`}
                  className={`flex size-9 shrink-0 items-center justify-center rounded-full border-2 transition-[background-color,scale] active:scale-90 ${
                    days < 0 ? "border-late text-late hover:bg-late-soft" : days === 0 ? "border-due text-due hover:bg-due-soft" : "border-line-strong text-muted hover:bg-tint"
                  }`}
                >
                  <Check size={16} aria-hidden />
                </button>
                <span className="min-w-0 flex-1">
                  <span className={`num block text-[14px] font-semibold ${days < 0 ? "text-late" : days === 0 ? "text-due" : ""}`}>
                    {days < 0 ? "Late, " : ""}
                    {relativeDay(f.dueOn, today)}
                    <span className="font-normal text-muted"> · {CHANNEL_LABEL[f.channel as FollowUpChannel] ?? f.channel}</span>
                  </span>
                  {f.plan && <span className="block truncate text-[12.5px] text-muted">{f.plan}</span>}
                </span>
                <button
                  type="button"
                  aria-label="Remove this follow-up"
                  onClick={() =>
                    start(async () => {
                      drop(f.id);
                      await removeFollowUpAction(f.id);
                    })
                  }
                  className="icon-btn reveal shrink-0 hover:!text-late"
                >
                  <Trash2 size={15} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <button type="button" onClick={() => setCompleting(items[0] && items[0].dueOn <= today ? items[0] : "adhoc")} className="btn btn-sm mt-3 w-full">
        <Check size={14} aria-hidden /> I followed up
      </button>
      {lastContactAt && <p className="num mt-2 text-[12.5px] text-muted">Last contact {formatDateTime(lastContactAt)}</p>}

      {done.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="mb-1.5 text-[12.5px] font-medium text-muted">How they went</p>
          <ol className="space-y-2">
            {history.map((f) => (
              <li key={f.id} className="text-[13px]">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {f.outcome ? <Pill tone={OUTCOME_TONE[f.outcome as FollowUpOutcome] ?? "neutral"}>{OUTCOME_LABEL[f.outcome as FollowUpOutcome] ?? f.outcome}</Pill> : <Pill>Done</Pill>}
                  <span className="num text-[12px] text-muted">
                    {formatDateTime(f.doneAt)} · {CHANNEL_LABEL[f.channel as FollowUpChannel] ?? f.channel}
                  </span>
                </span>
                {f.feedback && <span className="mt-0.5 block whitespace-pre-line">{f.feedback}</span>}
              </li>
            ))}
          </ol>
          {done.length > 3 && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="link mt-2 text-[13px]">
              {showAll ? "Show fewer" : `Show all ${done.length}`}
            </button>
          )}
        </div>
      )}

      {completing && (
        <CompleteFollowUpSheet
          open
          onClose={() => setCompleting(null)}
          lead={lead}
          followUp={completing === "adhoc" ? null : completing}
          onDone={() => completing !== "adhoc" && start(() => drop(completing.id))}
        />
      )}
      {planning && <ScheduleFollowUpSheet open onClose={() => setPlanning(false)} lead={lead} />}
    </section>
  );
}

/** The header's "Followed up": opens the sheet on the planned one that's due, or logs one that wasn't planned. */
export function FollowedUpButton({ lead, due, tile = false }: { lead: { id: string; title: string; stage: string }; due: PlannedFollowUp | null; tile?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {tile ? (
        // The phone's contact row (components/clients/contact-chips.tsx).
        <button type="button" onClick={() => setOpen(true)} className={actionTile}>
          <Check size={21} aria-hidden /> Followed up
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="btn">
          <Check size={15} aria-hidden /> Followed up
        </button>
      )}
      {open && <CompleteFollowUpSheet open onClose={() => setOpen(false)} lead={lead} followUp={due} />}
    </>
  );
}
