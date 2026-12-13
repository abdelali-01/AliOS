"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import { relativeDay } from "@/lib/dates";
import { handsOff, nextStage, stageLabel, stagesOf, type Pipeline, type Track } from "@/lib/stages";
import { t } from "@/lib/i18n";
import { moveStage } from "@/app/actions/deals";
import { haptic } from "@/lib/haptics";
import { SwipeRow } from "@/components/ui/swipe-row";
import { useToast } from "@/components/ui/toaster";
import { useStageHints } from "@/components/projects/stage-hints";
import { faceReact, reactionForStageMove } from "@/lib/face";

export type PhoneLead = {
  id: string;
  title: string;
  who: string;
  stage: string;
  budget: string;
  nextFollowUpAt: string | null;
};

const PARKED = "parked";

/**
 * The pipeline on a phone: stage chips with counts across the top, the leads
 * of the chosen stage as a list below. Swipe a lead right to move it to the
 * next stage (Undo in the toast). On the outbound track (P4.5), the last
 * stage's swipe hands the prospect to the pipeline.
 */
export function PhonePipeline({ leads, parked, today, stages, track = "inbound" }: { leads: PhoneLead[]; parked: PhoneLead[]; today: string; stages: Pipeline; track?: Track }) {
  const open = stagesOf(stages, track).map((s) => s.key);
  const firstBusy = open.find((s) => leads.some((l) => l.stage === s)) ?? open[0];
  const [stage, setStage] = useState<string>(firstBusy);
  const [items, move] = useOptimistic(leads, (state, { id, to }: { id: string; to: string }) => state.map((l) => (l.id === id ? { ...l, stage: to } : l)));
  const [, start] = useTransition();
  const toast = useToast();
  const hints = useStageHints();

  const shown = stage === PARKED ? parked : items.filter((l) => l.stage === stage);
  const chips: [string, string, number][] = [
    ...open.map((s): [string, string, number] => [s, stageLabel(stages, s), items.filter((l) => l.stage === s).length]),
    ...(parked.length ? [[PARKED, `${stageLabel(stages, "on_hold")} & ${stageLabel(stages, "lost")}`, parked.length] as [string, string, number]] : []),
  ];

  const advance = (lead: PhoneLead) => {
    const to = nextStage(stages, lead.stage);
    start(async () => {
      move({ id: lead.id, to });
      haptic("success");
      const hint = await moveStage(lead.id, to);
      if (hint?.refused) {
        hints.handle(hint, { id: lead.id, title: lead.title });
        return;
      }
      const reaction = reactionForStageMove(lead.stage, to);
      if (reaction) faceReact(reaction, { isFirstClient: !!hint?.firstClient });
      toast({
        title: handsOff(lead.stage, to) ? t("pipeline.board.handedOff", { title: lead.title, stage: stageLabel(stages, to) }) : `${lead.title} → ${stageLabel(stages, to)}`,
        action: { label: t("pipeline.board.undo"), onClick: async () => void (await moveStage(lead.id, lead.stage)) },
      });
    });
  };

  // What a right swipe does: Won, the hand-off to the pipeline, or just the next stage.
  const swipeLabel = (l: PhoneLead) => {
    const to = nextStage(stages, l.stage);
    if (to === "won") return stageLabel(stages, "won");
    return handsOff(l.stage, to) ? t("pipeline.board.toPipeline") : t("pipeline.phone.nextStage");
  };

  return (
    <div>
      <div role="tablist" aria-label={t("pipeline.phone.stages")} className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" data-rail>
        {chips.map(([key, label, n]) => {
          const on = key === stage;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                haptic();
                setStage(key);
              }}
              className={`flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-4 text-[15px] font-semibold whitespace-nowrap transition-colors active:scale-95 ${
                on ? "bg-ink text-paper" : "bg-surface text-ink"
              }`}
            >
              {label}
              <span className={`num rounded-full px-1.5 text-[12.5px] ${on ? "bg-paper/20" : "bg-sunken text-muted"}`}>{n}</span>
            </button>
          );
        })}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-[14px] bg-surface px-4 py-10 text-center text-muted">
          {t("pipeline.phone.none", { stage: chips.find(([k]) => k === stage)?.[1] ?? t("pipeline.phone.thisStage") })}
        </p>
      ) : (
        <ul className="overflow-hidden rounded-[14px] bg-surface">
          {shown.map((l) => {
            const late = !!l.nextFollowUpAt && l.nextFollowUpAt < today;
            const row = (
              <Link href={`/leads/${l.id}`} className="flex items-center gap-3 pl-4 active:bg-sunken">
                <span className="flex min-h-[64px] min-w-0 flex-1 items-center gap-3 border-b border-line py-2.5 pr-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[17px] font-medium">{l.title}</span>
                    <span className="block truncate text-[14px] text-muted">
                      {[l.who, stage === PARKED ? stageLabel(stages, l.stage) : null].filter(Boolean).join(" · ") || t("pipeline.phone.noContact")}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    {l.budget && <span className="num block text-[14px] font-medium">{l.budget}</span>}
                    {l.nextFollowUpAt && (
                      <span className={`num block text-[13px] ${late ? "font-medium text-late" : "text-muted"}`}>{relativeDay(l.nextFollowUpAt, today)}</span>
                    )}
                  </span>
                  <ChevronRight size={18} strokeWidth={2.25} aria-hidden className="-mr-1 shrink-0 text-line-strong" />
                </span>
              </Link>
            );
            return (
              <li key={l.id} className="[&:last-child_span]:border-b-0">
                {stage === PARKED ? (
                  row
                ) : (
                  <SwipeRow surface="bg-surface" start={{ label: swipeLabel(l), icon: ArrowRight, tone: "good", run: () => advance(l) }}>
                    {row}
                  </SwipeRow>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {stage !== PARKED && shown.length > 0 && (
        <p className="mt-2 px-4 text-[13px] text-muted">{t(track === "outbound" ? "pipeline.phone.swipeHintOutbound" : "pipeline.phone.swipeHint")}</p>
      )}
    </div>
  );
}
