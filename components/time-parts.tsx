import { deleteTimeEntry, restoreTimeEntry, addTimeEntry } from "@/app/actions/time";
import type { TimeRow } from "@/lib/data-time";
import { formatDuration } from "@/lib/duration";
import { formatTime, relativeDay, todayISO } from "@/lib/dates";
import { ActionForm, SubmitButton } from "./action-form";
import { UndoDelete } from "./ui/undo-delete";
import { EmptyState } from "./ui/empty-state";
import { UNSORTED, typeColor } from "@/lib/focus";
import type { ContextOptions } from "@/lib/work-context";
import { ContextLinks } from "./work-context";
import { ContextPicker } from "./context-picker";
import { Collapsible } from "./ui/collapsible";

export type TypeInfo = { id: string; name: string; color: string };
type LogRow = TimeRow & { workTypeId?: string | null; focusScore?: number | null; interruptions?: number | null };

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Entries grouped by day, newest first. */
export function TimeLog({
  entries,
  today,
  showDeal = true,
  types,
  limit,
  hideShort = false,
}: {
  entries: LogRow[];
  today: string;
  showDeal?: boolean;
  /** When given, each entry shows its work type and focus score. */
  types?: TypeInfo[];
  /** Show this many, and the rest behind "Show more". */
  limit?: number;
  /** Tuck finished sessions under a minute away: nothing was done in them. */
  hideShort?: boolean;
}) {
  const short = hideShort ? entries.filter((e) => e.endedAt && e.minutes < 1) : [];
  const shown = hideShort ? entries.filter((e) => !short.includes(e)) : entries;
  if (!shown.length && !short.length) {
    return <EmptyState scene="meetings" title="No time logged yet">Start a timer with the play button in the top bar or on a task, or add time by hand.</EmptyState>;
  }
  const first = limit ? shown.slice(0, limit) : shown;
  const rest = limit ? shown.slice(limit) : [];
  return (
    <div className="space-y-6">
      {shown.length === 0 && <p className="text-[13px] text-muted">Only sessions under a minute in this period.</p>}
      <TimeDays entries={first} today={today} showDeal={showDeal} types={types} />
      {rest.length > 0 && (
        <Collapsible summary="Older sessions" count={rest.length}>
          <TimeDays entries={rest} today={today} showDeal={showDeal} types={types} />
        </Collapsible>
      )}
      {short.length > 0 && (
        <Collapsible summary="Short sessions (under a minute)" count={short.length}>
          <TimeDays entries={short} today={today} showDeal={showDeal} types={types} />
        </Collapsible>
      )}
    </div>
  );
}

function TimeDays({ entries, today, showDeal, types }: { entries: LogRow[]; today: string; showDeal: boolean; types?: TypeInfo[] }) {
  if (!entries.length) return null;
  const days = new Map<string, LogRow[]>();
  for (const e of entries) {
    const key = todayISO(e.startedAt);
    days.set(key, [...(days.get(key) ?? []), e]);
  }
  return (
    <div className="space-y-6">
      {[...days.entries()].map(([date, rows]) => (
        <section key={date} aria-label={date}>
          <h3 className="mb-1 flex items-baseline justify-between border-b border-line pb-1.5 font-sans text-[13px] font-semibold">
            <span>{sentenceCase(relativeDay(date, today))}</span>
            <span className="num text-muted">{formatDuration(rows.reduce((s, r) => s + r.minutes, 0))}</span>
          </h3>
          <ul>
            {rows.map((e) => (
              <li key={e.id} className="group flex min-h-11 items-center gap-3 border-b border-line py-1.5 last:border-b-0">
                <span className="num w-24 shrink-0 text-[13px] text-muted">
                  {formatTime(e.startedAt)}–{e.endedAt ? formatTime(e.endedAt) : "now"}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {showDeal &&
                    (e.dealTitle || e.projectName ? (
                      <ContextLinks context={e} dealTab="time" projectTab="time" className="font-medium" />
                    ) : (
                      <span className="font-medium text-muted">Not linked</span>
                    ))}
                  {(e.description ?? e.taskTitle) && <span className="text-muted">{showDeal ? ", " : ""}{e.description ?? e.taskTitle}</span>}
                  {!showDeal && !e.description && !e.taskTitle && <span className="text-muted">Work session</span>}
                </span>
                {types && <TypeChip type={types.find((t) => t.id === e.workTypeId)} />}
                {types && e.focusScore ? (
                  <span className="num shrink-0 text-[12.5px] text-muted max-sm:hidden" title={e.interruptions ? `${e.interruptions} interruptions` : undefined}>
                    Focus {e.focusScore}/5
                  </span>
                ) : null}
                {!e.endedAt && <span className="rounded-full bg-due-soft px-2 text-[12px] font-semibold text-due">Running</span>}
                <span className="num w-16 text-right font-semibold">{formatDuration(e.minutes)}</span>
                {e.endedAt ? (
                  <UndoDelete label={`Delete ${formatDuration(e.minutes)} entry`} what="Time entry" remove={deleteTimeEntry.bind(null, e.id)} restore={restoreTimeEntry} />
                ) : (
                  <span className="size-9" aria-hidden />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** A work type as a colored dot and its name. */
export function TypeChip({ type }: { type?: TypeInfo }) {
  const color = type ? typeColor(type.color) : null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[12.5px] text-muted max-sm:hidden">
      <span aria-hidden className={`size-2 rounded-full ${color?.bg ?? UNSORTED.bg}`} />
      {type?.name ?? UNSORTED.name}
    </span>
  );
}

export function TimeEntryForm({
  today,
  dealId,
  projectId,
  options,
  types,
  onSuccess,
}: {
  today: string;
  dealId?: string;
  projectId?: string;
  /** Offer linking the time to one of these projects or deals. */
  options?: ContextOptions;
  types?: TypeInfo[];
  /** E.g. close the modal it's in. */
  onSuccess?: () => void;
}) {
  return (
    <ActionForm action={addTimeEntry} resetOnSuccess successText="Time added" onSuccess={onSuccess} className="space-y-3">
      {dealId && <input type="hidden" name="dealId" value={dealId} />}
      {projectId && <input type="hidden" name="projectId" value={projectId} />}
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <div>
          <label htmlFor="te-date" className="label">Day</label>
          <input id="te-date" name="date" type="date" required defaultValue={today} className="input" />
        </div>
        <div>
          <label htmlFor="te-duration" className="label">Time spent</label>
          <input id="te-duration" name="duration" required inputMode="text" autoComplete="off" spellCheck={false} placeholder="1:30…" className="input num w-28" />
        </div>
      </div>
      {!dealId && !projectId && options && (
        <div>
          <label htmlFor="te-context" className="label">Lead or project</label>
          <ContextPicker id="te-context" options={options} />
        </div>
      )}
      {types && types.length > 0 && (
        <div>
          <label htmlFor="te-type" className="label">Type</label>
          <select id="te-type" name="workTypeId" defaultValue="" className="input">
            <option value="">Automatic</option>
            {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
      )}
      <div>
        <label htmlFor="te-desc" className="label">What you worked on</label>
        <input id="te-desc" name="description" autoComplete="off" className="input" placeholder="Homepage layout, client call…" />
      </div>
      <p className="hint">Write 1:30, 1h30, 90m or 1.5.</p>
      <SubmitButton pendingText="Adding…">Add time</SubmitButton>
    </ActionForm>
  );
}
