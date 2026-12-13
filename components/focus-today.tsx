import { Flame } from "lucide-react";
import { formatDuration } from "@/lib/data-time";
import { StartFocusButton } from "./focus-start";
import { TimerWidget, type RunningTimer } from "./timer-widget";
import { OpenFocusModeButton } from "./focus-mode/open-button";

const R = 18;
const C = 2 * Math.PI * R;

/** Today's deep work against the goal, as a ring. The text beside it says the same. */
function GoalRing({ value, goal }: { value: number; goal: number }) {
  const share = goal > 0 ? Math.min(value / goal, 1) : 0;
  const done = value >= goal && goal > 0;
  return (
    <svg viewBox="0 0 44 44" className="size-11 shrink-0 -rotate-90" aria-hidden>
      <circle cx="22" cy="22" r={R} fill="none" strokeWidth="5" className="stroke-sunken" />
      <circle
        cx="22"
        cy="22"
        r={R}
        fill="none"
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={C}
        strokeDashoffset={C * (1 - share)}
        className={`transition-[stroke-dashoffset] duration-500 motion-reduce:transition-none ${done ? "stroke-good" : "stroke-primary"}`}
      />
    </svg>
  );
}

/**
 * Today, whatever period is on screen: deep work against the goal, the streak,
 * the week's focus score, and the way to start (or the session already running).
 */
export function FocusToday({
  summary,
  running,
}: {
  summary: { goal: number; deepToday: number; totalToday: number; streak: number; weekdaysOnly: boolean; weekScore: number | null };
  running: RunningTimer;
}) {
  const left = Math.max(summary.goal - summary.deepToday, 0);
  return (
    <section aria-label="Today" data-tour="focus-start" className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-line bg-surface px-3 py-2.5">
      <div className="flex items-center gap-3">
        <GoalRing value={summary.deepToday} goal={summary.goal} />
        <div>
          <p className="text-[12px] font-medium text-muted">Today</p>
          <p className="num text-[15px] leading-tight">
            <span className="font-display text-[18px] font-semibold">{formatDuration(summary.deepToday)}</span>{" "}
            <span className="text-muted">deep of {formatDuration(summary.goal)}</span>
          </p>
          <p className="num text-[12px] text-muted">
            {left > 0 ? `${formatDuration(left)} to go` : "Goal reached"} · {formatDuration(summary.totalToday)} tracked
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2" title={summary.weekdaysOnly ? "Workdays in a row that reached the goal" : "Days in a row that reached the goal"}>
        <Flame size={20} aria-hidden className={summary.streak ? "text-due" : "text-faint"} />
        <div>
          <p className="num font-display text-[18px] leading-tight font-semibold">
            {summary.streak} {summary.streak === 1 ? "day" : "days"}
          </p>
          <p className="text-[12px] text-muted">Streak</p>
        </div>
      </div>

      <div>
        <p className="num font-display text-[18px] leading-tight font-semibold">{summary.weekScore ? `${summary.weekScore.toFixed(1)} / 5` : "–"}</p>
        <p className="text-[12px] text-muted">Focus, last 7 days</p>
      </div>

      <div className="ml-auto flex items-center gap-2">
        {running ? (
          <>
            <TimerWidget running={running} />
            <OpenFocusModeButton className="btn btn-primary btn-sm" />
          </>
        ) : (
          <StartFocusButton className="btn btn-primary" />
        )}
      </div>
    </section>
  );
}
