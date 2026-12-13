"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { ArrowRight, CalendarClock, GripVertical, MoreHorizontal } from "lucide-react";
import { moveStage } from "@/app/actions/deals";
import { firstStage, handsOff, stageLabel, stagesOf, type Pipeline, type Track } from "@/lib/stages";
import { budgetValue, formatBudget, formatMoney } from "@/lib/format";
import { formatDay } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "./ui/menu";
import { useToast } from "./ui/toaster";
import { useStageHints } from "./projects/stage-hints";
import { faceReact, reactionForStageMove } from "@/lib/face";

export type BoardDeal = {
  id: string;
  title: string;
  stage: string;
  contactName: string | null;
  company: string | null;
  source?: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  currency: string;
  nextFollowUpAt: string | null;
  priority: string;
};

/**
 * One track's board (P4.5): its open stages as columns. Inbound cards show
 * budgets and column totals; outbound cards show the channel, and the last
 * outbound column hands each prospect to the pipeline in one press.
 */
export function PipelineBoard({ deals, today, stages, track = "inbound" }: { deals: BoardDeal[]; today: string; stages: Pipeline; track?: Track }) {
  const [items, moveOptimistic] = useOptimistic(deals, (state, { id, stage }: { id: string; stage: string }) =>
    state.map((d) => (d.id === id ? { ...d, stage } : d)),
  );
  const [, startTransition] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const toast = useToast();
  const hints = useStageHints();
  const columns = stagesOf(stages, track);
  const outbound = track === "outbound";
  const intoPipeline = firstStage(stages, "inbound");

  const move = (id: string, stage: string) => {
    const deal = items.find((d) => d.id === id);
    if (!deal || deal.stage === stage) return;
    const previous = deal.stage;
    startTransition(async () => {
      moveOptimistic({ id, stage });
      const hint = await moveStage(id, stage);
      hints.handle(hint, { id, title: deal.title });
      const reaction = hint?.refused ? null : reactionForStageMove(previous, stage);
      if (reaction) faceReact(reaction, { spot: `deal-${id}`, amount: deal.budgetMax ?? deal.budgetMin ?? undefined, isFirstClient: !!hint?.firstClient });
      // Won opens the new project instead; the other moves can be undone. A refused move says why instead.
      if (!hint?.project && !hint?.refused) {
        const label = stageLabel(stages, stage);
        toast({
          title: handsOff(previous, stage) ? t("pipeline.board.handedOff", { title: deal.title, stage: label }) : t("pipeline.board.moved", { title: deal.title, stage: label }),
          action: { label: t("pipeline.board.undo"), onClick: async () => void (await moveStage(id, previous)) },
        });
      }
    });
  };

  const drop = (stage: string) => {
    const id = dragging;
    setDragging(null);
    setOver(null);
    if (id) move(id, stage);
  };

  return (
    <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-6 sm:-mx-6 sm:px-6 md:mx-0 md:snap-none md:px-0">
      {columns.map(({ key: stage, label }, ci) => {
        const column = items.filter((d) => d.stage === stage);
        const lastOutbound = outbound && ci === columns.length - 1;
        const totals: Record<string, number> = {};
        if (!outbound) for (const d of column) totals[d.currency] = (totals[d.currency] ?? 0) + budgetValue(d.budgetMin, d.budgetMax);
        const totalText = Object.entries(totals)
          .filter(([, v]) => v)
          .map(([c, v]) => formatMoney(Math.round(v), c))
          .join(" + ");
        return (
          <section
            key={stage}
            aria-label={column.length === 1 ? t("pipeline.board.columnOne", { stage: label }) : t("pipeline.board.columnMany", { stage: label, n: column.length })}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(stage);
            }}
            onDragLeave={() => setOver((o) => (o === stage ? null : o))}
            onDrop={() => drop(stage)}
            className={`flex w-[78vw] max-w-72 shrink-0 snap-start flex-col rounded-2xl p-2 transition-colors sm:w-64 xl:w-auto xl:max-w-none xl:min-w-56 xl:flex-1 ${
              over === stage ? "bg-tint ring-2 ring-primary/40" : "bg-tint/60"
            }`}
          >
            <header className="flex items-baseline gap-2 px-2 pt-1.5 pb-3">
              <h2 className="font-sans text-[14px] font-semibold">{label}</h2>
              <span className="num rounded-full bg-surface px-2 text-[12px] font-semibold text-muted">{column.length}</span>
              {totalText && <span className="num ml-auto truncate text-[12.5px] text-muted">{totalText}</span>}
            </header>
            <ul className="flex min-h-28 flex-col gap-2">
              {column.map((deal) => {
                const followUp = deal.nextFollowUpAt;
                const overdue = !!followUp && followUp < today;
                const dueToday = followUp === today;
                const budget = outbound ? "" : formatBudget(deal.budgetMin, deal.budgetMax, deal.currency);
                const channel = outbound ? deal.source : null;
                return (
                  <li
                    key={deal.id}
                    data-buddy-card={`deal-${deal.id}`}
                    draggable
                    onDragStart={() => setDragging(deal.id)}
                    onDragEnd={() => setDragging(null)}
                    className={`group relative rounded-xl border border-line bg-surface p-3 shadow-[0_1px_0_var(--line)] transition-[border-color,opacity] hover:border-primary/40 ${
                      dragging === deal.id ? "opacity-40" : ""
                    }`}
                  >
                    <div className="flex items-start gap-1">
                      <GripVertical size={14} aria-hidden className="reveal mt-1 -ml-1 shrink-0 cursor-grab text-faint max-sm:hidden pointer-coarse:hidden" />
                      <Link href={`/leads/${deal.id}`} className="min-w-0 flex-1 font-semibold leading-snug after:absolute after:inset-0 after:content-['']">
                        {deal.title}
                      </Link>
                      <div className="relative z-10 -mt-1.5 -mr-1.5">
                        <Menu label={t("pipeline.board.moveLabel", { title: deal.title })} trigger={<MoreHorizontal size={16} />} triggerClassName="icon-btn hit size-8 reveal" width="w-56">
                          <MenuLabel>{t("pipeline.board.moveTo")}</MenuLabel>
                          {columns.filter((s) => s.key !== stage).map((s) => (
                            <MenuItem key={s.key} onSelect={() => move(deal.id, s.key)}>{s.label}</MenuItem>
                          ))}
                          <MenuSeparator />
                          {outbound ? (
                            <MenuItem onSelect={() => move(deal.id, intoPipeline)}>{t("pipeline.board.toPipeline")}</MenuItem>
                          ) : (
                            <MenuItem onSelect={() => move(deal.id, "won")}>{t("pipeline.board.wonStart", { won: stageLabel(stages, "won") })}</MenuItem>
                          )}
                          <MenuItem onSelect={() => move(deal.id, "on_hold")}>{stageLabel(stages, "on_hold")}</MenuItem>
                          {outbound && <MenuItem onSelect={() => move(deal.id, "lost")}>{stageLabel(stages, "lost")}</MenuItem>}
                        </Menu>
                      </div>
                    </div>
                    {(deal.contactName || deal.company) && (
                      <p className="mt-0.5 truncate pl-3.5 text-[13px] text-muted">{[deal.contactName, deal.company].filter(Boolean).join(", ")}</p>
                    )}
                    {(budget || channel || followUp || deal.priority === "high") && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pl-3.5 text-[12.5px]">
                        {budget && <span className="num font-medium">{budget}</span>}
                        {channel && <span className="rounded bg-tint px-1.5 font-medium text-muted">{channel}</span>}
                        {deal.priority === "high" && <span className="rounded bg-late-soft px-1.5 font-semibold text-late">{t("pipeline.board.high")}</span>}
                        {followUp && (
                          <span
                            title={t("pipeline.board.nextFollowUp")}
                            className={`num ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 ${
                              overdue ? "bg-late-soft font-medium text-late" : dueToday ? "bg-due-soft font-medium text-due" : "text-muted"
                            }`}
                          >
                            <CalendarClock size={12} aria-hidden />
                            {overdue ? t("pipeline.board.overdue", { day: formatDay(followUp) }) : dueToday ? t("pipeline.board.today") : formatDay(followUp)}
                          </span>
                        )}
                      </div>
                    )}
                    {lastOutbound && (
                      <button
                        type="button"
                        onClick={() => move(deal.id, intoPipeline)}
                        aria-label={t("pipeline.board.toPipelineHint", { title: deal.title })}
                        className="btn btn-sm relative z-10 mt-2.5 ml-3.5 min-h-9 gap-1.5 pointer-coarse:min-h-10"
                      >
                        {t("pipeline.board.toPipeline")} <ArrowRight size={14} aria-hidden />
                      </button>
                    )}
                  </li>
                );
              })}
              {column.length === 0 && (
                <li className="flex flex-1 items-center justify-center rounded-xl border-2 border-dashed border-line-strong/70 px-3 py-6 text-center text-[13px] text-faint">
                  {t(outbound ? "pipeline.board.dropProspect" : "pipeline.board.dropHere")}
                </li>
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
