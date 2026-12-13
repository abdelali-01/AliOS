"use client";

import Link from "next/link";
import { Gavel } from "lucide-react";
import { addPlanDecision, deletePlanDecision, restorePlanDecision } from "@/app/actions/plan";
import type { PlanDecision } from "@/lib/data-plan";
import { formatDay } from "@/lib/dates";
import { ActionForm, SubmitButton } from "../action-form";
import { UndoDelete } from "../ui/undo-delete";

/** Decisions made in the period, with a quick form to log one. */
export function DecisionLog({
  decisions,
  deals,
  defaultDate,
  showHeading = true,
}: {
  decisions: PlanDecision[];
  deals: { id: string; title: string }[];
  defaultDate: string;
  /** Off when a collapsible section already names it. */
  showHeading?: boolean;
}) {
  return (
    <section id="decisions" aria-labelledby="decisions-h" className="scroll-mt-20">
      <div className={showHeading ? "mb-2 flex items-baseline justify-between gap-2 border-b border-line pb-1.5" : "sr-only"}>
        <h3 id="decisions-h" className="flex items-center gap-1.5 font-sans text-[14px] font-semibold">
          <Gavel size={14} aria-hidden className="text-type-3" /> Decisions
        </h3>
        {decisions.length > 0 && <span className="num text-[12px] text-muted">{decisions.length}</span>}
      </div>
      {decisions.length === 0 ? (
        <p className="pb-2 text-[12.5px] text-faint">Nothing decided in this period yet. Write choices down so you don&apos;t remake them.</p>
      ) : (
        <ul className="mb-2 divide-y divide-line">
          {decisions.map((d) => (
            <li key={d.id} className="group flex items-start gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] leading-snug font-medium">{d.summary}</p>
                {d.why && <p className="mt-0.5 text-[12.5px] text-muted">Why: {d.why}</p>}
                <p className="mt-0.5 flex flex-wrap gap-x-2 text-[12px] text-faint">
                  <span className="num">{formatDay(d.decidedOn)}</span>
                  {d.dealId && d.dealTitle && (
                    <Link href={`/leads/${d.dealId}?tab=notes`} className="hover:text-primary">{d.dealTitle}</Link>
                  )}
                </p>
              </div>
              <UndoDelete label={`Delete decision “${d.summary}”`} what="Decision" remove={() => deletePlanDecision(d.id)} restore={restorePlanDecision} />
            </li>
          ))}
        </ul>
      )}
      <div className="border-t border-line pt-3">
        <h3 className="mb-2 font-sans text-[13.5px] font-semibold">New decision</h3>
        <ActionForm action={addPlanDecision} resetOnSuccess successText="Decision added" className="space-y-2">
          <div>
            <label htmlFor="decision-summary" className="label">What did you decide?</label>
            <input id="decision-summary" name="summary" required maxLength={500} className="input text-[13.5px]" placeholder="No client calls on Fridays…" />
          </div>
          <div>
            <label htmlFor="decision-why" className="label">Why <span className="font-normal text-faint">(optional)</span></label>
            <input id="decision-why" name="why" maxLength={1000} className="input text-[13.5px]" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="decision-date" className="label">Date</label>
              <input id="decision-date" name="decidedOn" type="date" defaultValue={defaultDate} className="input text-[13.5px]" />
            </div>
            <div>
              <label htmlFor="decision-deal" className="label">Lead or project</label>
              <select id="decision-deal" name="dealId" defaultValue="" className="input text-[13.5px]">
                <option value="">None</option>
                {deals.map((d) => (
                  <option key={d.id} value={d.id}>{d.title}</option>
                ))}
              </select>
            </div>
          </div>
          <SubmitButton pendingText="Adding…" className="btn btn-primary btn-sm">Add decision</SubmitButton>
        </ActionForm>
      </div>
    </section>
  );
}
