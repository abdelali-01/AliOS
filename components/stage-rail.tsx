"use client";

import { useOptimistic, useState, useTransition } from "react";
import { ArrowRight, Check, MoreHorizontal, PauseCircle, XCircle, RotateCcw } from "lucide-react";
import { moveStage } from "@/app/actions/deals";
import { firstStage, isOpenStage, isOutboundStage, lifecycle, stageLabel, trackOf, type Pipeline, type Track } from "@/lib/stages";
import { Menu, MenuItem } from "./ui/menu";
import { MiniFace } from "./face";
import { useToast } from "./ui/toaster";
import { Modal } from "./ui/modal";
import { useStageHints } from "./projects/stage-hints";
import { faceReact, reactionForStageMove } from "@/lib/face";

/**
 * The lead's stages as a line of stations. Click a station to move the lead.
 * "Won" is marked with the small AliOS face: the moment the lead becomes a project.
 * An outbound prospect (P4.5) gets the outbound stations, ending in the
 * pipeline's first stage: the hand-off.
 */
export function StageRail({ dealId, dealTitle, stage, stages, origin = "inbound" }: { dealId: string; dealTitle: string; stage: string; stages: Pipeline; origin?: Track }) {
  const label = (key: string) => stageLabel(stages, key);
  const [current, setCurrent] = useOptimistic(stage);
  // On hold and Lost keep the track the lead started on, to reopen it there.
  const track: Track = isOpenStage(current) ? trackOf(current) : origin;
  const rail = lifecycle(stages, track).map((s) => s.key);
  const handOff = track === "outbound" ? rail.at(-1) : undefined;
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState("");
  const [losing, setLosing] = useState(false);
  const toast = useToast();
  const hints = useStageHints();
  const index = rail.indexOf(current);
  const offTrack = current === "lost" || current === "on_hold";

  const go = (next: string, why?: string) =>
    startTransition(async () => {
      const previous = current;
      setCurrent(next);
      const hint = await moveStage(dealId, next, why);
      const reaction = hint?.refused ? null : reactionForStageMove(previous, next);
      if (reaction) faceReact(reaction, { spot: `deal-${dealId}`, isFirstClient: !!hint?.firstClient });
      // Won opens the new project instead; the other moves can be undone. A refused move says why instead.
      if (!hint?.project && !hint?.refused) {
        toast({
          title: `Moved to ${label(next)}`,
          action: { label: "Undo", onClick: async () => void (await moveStage(dealId, previous)) },
        });
      }
      hints.handle(hint, { id: dealId, title: dealTitle });
    });

  return (
    <div aria-busy={pending} data-buddy-card={`deal-${dealId}`}>
      <div className="flex items-start gap-2">
        <ol data-rail className="-mx-1 flex min-w-0 flex-1 overflow-x-auto px-1 pt-1 pb-2 [scrollbar-width:none]" aria-label="Lead stage">
          {rail.map((s, i) => {
            const reached = !offTrack && i <= index;
            const isCurrent = s === current;
            const isWin = s === "won";
            const isHandOff = s === handOff;
            return (
              <li key={s} className={`relative flex min-w-[92px] flex-1 flex-col items-center ${isWin || isHandOff ? "ml-4" : ""}`}>
                {i > 0 && (
                  <span
                    aria-hidden
                    className={`absolute top-[13px] right-1/2 h-[3px] w-full rounded-full ${
                      reached ? "bg-primary" : isWin || isHandOff ? "bg-[repeating-linear-gradient(90deg,var(--line-strong)_0_5px,transparent_5px_9px)]" : "bg-line-strong"
                    }`}
                  />
                )}
                <button
                  type="button"
                  onClick={() => go(s)}
                  disabled={isCurrent || pending}
                  aria-current={isCurrent ? "step" : undefined}
                  aria-label={`${label(s)}${isCurrent ? " (current stage)" : ""}`}
                  title={isCurrent ? label(s) : isHandOff ? `Move to the pipeline, under ${label(s)}` : `Move to ${label(s)}`}
                  className={`relative z-10 flex size-[29px] cursor-pointer items-center justify-center rounded-full border-[3px] transition-transform duration-150 disabled:cursor-default ${
                    isCurrent
                      ? "border-primary bg-surface ring-4 ring-primary/15"
                      : reached
                        ? "border-primary bg-primary text-on-primary hover:scale-110"
                        : "border-line-strong bg-surface text-faint hover:scale-110 hover:border-primary hover:text-primary"
                  }`}
                >
                  {isCurrent ? (
                    isWin ? <MiniFace size={16} className="station-dot" /> : <span className="station-dot size-[9px] rounded-full bg-primary" />
                  ) : isWin ? (
                    <MiniFace size={14} />
                  ) : isHandOff ? (
                    <ArrowRight size={13} strokeWidth={2.75} aria-hidden />
                  ) : reached ? (
                    <Check size={13} strokeWidth={3} aria-hidden />
                  ) : null}
                </button>
                <span
                  className={`mt-2 px-1 text-center text-[12.5px] leading-tight whitespace-nowrap ${
                    isCurrent ? "font-semibold text-ink" : reached ? "text-muted" : "text-faint"
                  }`}
                >
                  {isHandOff ? "Pipeline" : label(s)}
                </span>
              </li>
            );
          })}
        </ol>
        <Menu label="More stage options" trigger={<MoreHorizontal size={18} />}>
          {offTrack ? (
            <MenuItem onSelect={() => go(firstStage(stages, origin))}>
              <RotateCcw size={15} aria-hidden /> {origin === "outbound" ? "Reopen as a prospect" : "Reopen as a new lead"}
            </MenuItem>
          ) : null}
          {isOutboundStage(current) && handOff && (
            <MenuItem onSelect={() => go(handOff)}>
              <ArrowRight size={15} aria-hidden /> Move to pipeline
            </MenuItem>
          )}
          {current !== "on_hold" && (
            <MenuItem onSelect={() => go("on_hold")}>
              <PauseCircle size={15} aria-hidden /> Put on hold
            </MenuItem>
          )}
          {current !== "lost" && (
            <MenuItem danger onSelect={() => setLosing(true)}>
              <XCircle size={15} aria-hidden /> Mark as lost…
            </MenuItem>
          )}
        </Menu>
      </div>

      {offTrack && (
        <p className={`mt-1 inline-flex items-center gap-2 rounded-full px-3 py-1 text-[13px] font-medium ${current === "lost" ? "bg-late-soft text-late" : "bg-due-soft text-due"}`}>
          {current === "lost" ? <XCircle size={14} aria-hidden /> : <PauseCircle size={14} aria-hidden />}
          {label(current)}. Pick a station above to bring it back.
        </p>
      )}
      {!offTrack && (
        <p className="sr-only" aria-live="polite">
          {isOutboundStage(current) ? "Prospect" : isOpenStage(current) ? "Lead" : label("won")}: {label(current)}
        </p>
      )}

      <Modal open={losing} onClose={() => setLosing(false)} title="Mark this lead as lost" description="The reason is kept with the lead, so you can spot patterns later.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setLosing(false);
            go("lost", reason);
            setReason("");
          }}
        >
          <label htmlFor="lost-reason" className="label">Why was it lost?</label>
          <input
            id="lost-reason"
            className="input"
            placeholder="Budget too low, went with an agency…"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            autoFocus
          />
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setLosing(false)}>Cancel</button>
            <button type="submit" className="btn btn-solid-danger">Mark as lost</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
