"use client";

import { saveReview } from "@/app/actions/plan";
import type { GoalPeriod } from "@/lib/periods";
import { ActionForm, SubmitButton } from "../action-form";
import { useClosePanel } from "./plan-ui";

/** The end-of-period review, shown in a modal. Its top 3 become next period's suggested goals. */
export function ReviewForm({
  period,
  date,
  nextName,
  existing,
  stats,
}: {
  period: GoalPeriod;
  date: string;
  /** "Week 44" */
  nextName: string;
  existing: { wins: string | null; misses: string | null; lessons: string | null; priorities: string[] } | null;
  stats: { tasksDone: number; tasksPlanned: number; goalsReached: number; goals: number };
}) {
  const close = useClosePanel();
  const id = `review-${period}`;
  return (
    <ActionForm action={saveReview} successText="Review saved" onSuccess={close} className="space-y-4">
      <input type="hidden" name="period" value={period} />
      <input type="hidden" name="date" value={date} />
      <dl className="grid grid-cols-2 gap-2 text-[12.5px]">
        <div className="rounded-lg bg-tint/70 px-3 py-2">
          <dt className="text-muted">Tasks done</dt>
          <dd className="num text-[17px] font-semibold">
            {stats.tasksDone}
            <span className="text-[12.5px] font-normal text-muted"> / {stats.tasksPlanned}</span>
          </dd>
        </div>
        <div className="rounded-lg bg-tint/70 px-3 py-2">
          <dt className="text-muted">Goals reached</dt>
          <dd className="num text-[17px] font-semibold">
            {stats.goalsReached}
            <span className="text-[12.5px] font-normal text-muted"> / {stats.goals}</span>
          </dd>
        </div>
      </dl>
      <div>
        <label htmlFor={`${id}-wins`} className="label">What went well</label>
        <textarea id={`${id}-wins`} name="wins" rows={2} maxLength={2000} defaultValue={existing?.wins ?? ""} autoFocus className="input min-h-16 text-[13.5px]" />
      </div>
      <div>
        <label htmlFor={`${id}-misses`} className="label">What didn&apos;t work</label>
        <textarea id={`${id}-misses`} name="misses" rows={2} maxLength={2000} defaultValue={existing?.misses ?? ""} className="input min-h-16 text-[13.5px]" />
      </div>
      <div>
        <label htmlFor={`${id}-lessons`} className="label">What you&apos;ll change</label>
        <textarea id={`${id}-lessons`} name="lessons" rows={2} maxLength={2000} defaultValue={existing?.lessons ?? ""} className="input min-h-16 text-[13.5px]" />
      </div>
      <fieldset>
        <legend className="label">Top 3 for {nextName}</legend>
        <div className="space-y-1.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-2">
              <span aria-hidden className="num w-4 text-right text-[12.5px] text-faint">{i + 1}</span>
              <label htmlFor={`${id}-p${i}`} className="sr-only">Priority {i + 1}</label>
              <input id={`${id}-p${i}`} name="priority" maxLength={200} autoComplete="off" defaultValue={existing?.priorities[i] ?? ""} className="input min-h-9 py-1 text-[13.5px]" />
            </div>
          ))}
        </div>
        <p className="hint">They show up as suggested goals when {nextName} starts.</p>
      </fieldset>
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <button type="button" onClick={close} className="btn">Cancel</button>
        <SubmitButton pendingText="Saving…">Save review</SubmitButton>
      </div>
    </ActionForm>
  );
}
