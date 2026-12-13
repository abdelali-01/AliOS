"use client";

import Link from "next/link";
import { useOptimistic, useTransition, type KeyboardEvent } from "react";
import { Check } from "lucide-react";
import { moveProjectStage } from "@/app/actions/projects";
import { useToast } from "../ui/toaster";

type Station = { id: string; name: string; position: number };

/**
 * The project's own process as a line of stations, like the deal stage line.
 * Click a station (or use the arrow keys and Enter) to move the project.
 */
export function ProjectStageRail({
  projectId,
  stages,
  currentStageId,
}: {
  projectId: string;
  stages: Station[];
  currentStageId: string | null;
}) {
  const [current, setCurrent] = useOptimistic(currentStageId);
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const index = stages.findIndex((s) => s.id === current);

  if (!stages.length) {
    return (
      <p className="text-muted">
        This project has no stages yet.{" "}
        <Link href={`/projects/${projectId}?tab=setup`} className="font-medium text-primary hover:underline">Add its stages</Link>
      </p>
    );
  }

  const go = (next: Station) =>
    startTransition(async () => {
      const previous = current;
      setCurrent(next.id);
      const { notice } = await moveProjectStage(projectId, next.id);
      toast({
        title: `Moved to ${next.name}`,
        action: previous ? { label: "Undo", onClick: async () => void (await moveProjectStage(projectId, previous)) } : undefined,
      });
      if (notice) toast({ title: notice });
    });

  // Arrow keys move focus along the line; Enter or Space moves the project.
  const onKey = (e: KeyboardEvent<HTMLOListElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const to =
      e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : Math.min(Math.max(at + (e.key === "ArrowRight" ? 1 : -1), 0), buttons.length - 1);
    e.preventDefault();
    buttons[to]?.focus();
  };

  return (
    <div aria-busy={pending}>
      <ol data-rail onKeyDown={onKey} className="-mx-1 flex min-w-0 overflow-x-auto px-1 pt-1 pb-2 [scrollbar-width:none]" aria-label="Project stage">
        {stages.map((s, i) => {
          const reached = i <= index;
          const isCurrent = s.id === current;
          return (
            <li key={s.id} className="relative flex min-w-[92px] flex-1 flex-col items-center">
              {i > 0 && (
                <span aria-hidden className={`absolute top-[13px] right-1/2 h-[3px] w-full rounded-full ${reached ? "bg-primary" : "bg-line-strong"}`} />
              )}
              <button
                type="button"
                onClick={() => !isCurrent && go(s)}
                aria-disabled={isCurrent || pending}
                aria-current={isCurrent ? "step" : undefined}
                aria-label={`${s.name}${isCurrent ? " (current stage)" : reached ? " (done)" : ""}`}
                title={isCurrent ? s.name : `Move to ${s.name}`}
                className={`relative z-10 flex size-[29px] cursor-pointer items-center justify-center rounded-full border-[3px] transition-transform duration-150 aria-disabled:cursor-default ${
                  isCurrent
                    ? "border-primary bg-surface ring-4 ring-primary/15"
                    : reached
                      ? "border-primary bg-primary text-on-primary hover:scale-110"
                      : "border-line-strong bg-surface text-faint hover:scale-110 hover:border-primary hover:text-primary"
                }`}
              >
                {isCurrent ? (
                  <span className="station-dot size-[9px] rounded-full bg-primary" />
                ) : reached ? (
                  <Check size={13} strokeWidth={3} aria-hidden />
                ) : null}
              </button>
              <span
                className={`mt-2 px-1 text-center text-[12.5px] leading-tight whitespace-nowrap ${
                  isCurrent ? "font-semibold text-ink" : reached ? "text-muted" : "text-faint"
                }`}
              >
                {s.name}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="sr-only" aria-live="polite">
        Stage {index + 1} of {stages.length}: {stages[index]?.name ?? "none"}
      </p>
    </div>
  );
}
