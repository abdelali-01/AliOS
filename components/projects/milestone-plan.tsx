"use client";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { Plus, SlidersHorizontal } from "lucide-react";
import { addPlanRemainder, createInvoice, deleteMilestone, restoreMilestone } from "@/app/actions/money";
import type { InvoiceState } from "@/lib/money";
import { InvoiceBadge } from "../invoice-badge";
import { ModalButton } from "../ui/modal";
import { Pill } from "../ui/pill";
import { UndoDelete } from "../ui/undo-delete";

export type PlanRow = {
  id: string;
  label: string;
  amount: string;
  /** Formatted, or null. */
  due: string | null;
  invoice: { id: string; number: string; state: InvoiceState } | null;
};

export type PlanTotals = {
  /** Formatted sum of the parts, and the price. */
  planned: string;
  price: string;
  /** The price minus the parts: above zero something is missing, below zero the plan is over. */
  gap: number;
  gapText: string;
};

/**
 * The payment plan as a table: what each part of the price is, and where it
 * stands (not billed, invoiced, paid). Tick the unbilled ones to invoice them.
 * When the parts don't add up to the price, it says so and offers the fix.
 */
export function MilestonePlan({ dealId, rows, totals, planner }: { dealId: string; rows: PlanRow[]; totals: PlanTotals | null; planner?: ReactNode }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [adding, startAdding] = useTransition();
  const toggle = (id: string, on: boolean) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));

  return (
    <>
      <form action={createInvoice}>
        <input type="hidden" name="dealId" value={dealId} />
        <div className="sheet relative overflow-x-auto">
          <table className="stack w-full text-left text-[14px]">
            <thead className="border-b border-line text-[12.5px] font-medium text-muted">
              <tr>
                <th className="w-10 px-3 py-2"><span className="sr-only">Pick to invoice</span></th>
                <th className="py-2 pr-3 font-medium">Part</th>
                <th className="py-2 pr-3 text-right font-medium">Amount</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="w-12"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id} className="group border-b border-line last:border-b-0">
                  <td className="px-3 py-2.5">
                    {!m.invoice && (
                      <input
                        type="checkbox"
                        name="milestoneId"
                        value={m.id}
                        checked={picked.includes(m.id)}
                        onChange={(e) => toggle(m.id, e.target.checked)}
                        aria-label={`Invoice ${m.label}`}
                        className="size-5 cursor-pointer accent-[var(--primary)]"
                      />
                    )}
                  </td>
                  <td className="cell-title py-2.5 pr-3">
                    <span className="font-medium">{m.label}</span>
                    {m.due && <span className="num block text-[12.5px] text-muted">Due {m.due}</span>}
                  </td>
                  <td className="num py-2.5 pr-3 text-right font-semibold whitespace-nowrap">{m.amount}</td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">
                    {m.invoice ? (
                      <Link href={`/money/invoices/${m.invoice.id}`} className="inline-flex items-center gap-2 hover:text-primary" title={`Open invoice ${m.invoice.number}`}>
                        <InvoiceBadge state={m.invoice.state} />
                        <span className="num text-[12.5px] text-muted">{m.invoice.number}</span>
                      </Link>
                    ) : (
                      <Pill tone="neutral" dot={false}>Not billed</Pill>
                    )}
                  </td>
                  <td className="cell-action pr-2 text-right">
                    {!m.invoice && (
                      <UndoDelete label={`Delete ${m.label} from the plan`} what="Milestone" remove={deleteMilestone.bind(null, dealId, m.id)} restore={restoreMilestone} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            {totals && (
              <tfoot className="border-t border-line text-[13px]">
                <tr>
                  <td />
                  <td className="py-2.5 pr-3 text-muted">Planned</td>
                  <td className="num py-2.5 pr-3 text-right font-semibold whitespace-nowrap">{totals.planned}</td>
                  <td colSpan={2} className="num py-2.5 pr-3 whitespace-nowrap text-muted">of {totals.price}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {picked.length > 0 && (
          <div className="mt-3 flex items-center gap-3">
            <button className="btn btn-primary">
              Create invoice from {picked.length} {picked.length === 1 ? "part" : "parts"}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setPicked([])}>Clear</button>
          </div>
        )}
      </form>

      {/* Outside the form: Enter in the planner must not create an invoice. */}
      {totals && totals.gap > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-due/30 bg-due-soft px-4 py-3">
          <p className="min-w-0 flex-1 basis-56 text-[13.5px]">
            <span className="num font-semibold">{totals.gapText}</span> of the price isn&apos;t in the plan yet.
          </p>
          <button type="button" className="btn btn-primary btn-sm" disabled={adding} onClick={() => startAdding(() => addPlanRemainder(dealId))}>
            <Plus size={14} aria-hidden /> {adding ? "Adding…" : "Add it as the final payment"}
          </button>
          {planner && (
            <ModalButton className="btn btn-sm" trigger={<><SlidersHorizontal size={14} aria-hidden /> Split it</>} title="Plan the payments" size="lg">
              {planner}
            </ModalButton>
          )}
        </div>
      )}
      {totals && totals.gap < 0 && (
        <p className="mt-3 text-[13.5px] font-medium text-late">
          The plan is <span className="num">{totals.gapText}</span> over the price. Lower or remove a part that isn&apos;t billed yet.
        </p>
      )}
    </>
  );
}
