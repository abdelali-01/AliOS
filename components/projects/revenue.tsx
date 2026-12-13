"use client";

import { addRevenue, deleteRevenue, restoreRevenue } from "@/app/actions/projects";
import { CURRENCIES } from "@/lib/stages";
import { formatDay } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import type { ProjectRevenue } from "@/lib/db/schema";
import { ActionForm, SubmitButton } from "../action-form";
import { UndoDelete } from "../ui/undo-delete";
import { EmptyState } from "../ui/empty-state";

export function RevenueForm({ projectId, currency, today }: { projectId: string; currency: string; today: string }) {
  return (
    <ActionForm action={addRevenue} resetOnSuccess successText="Income recorded" className="mb-4">
      <input type="hidden" name="projectId" value={projectId} />
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_10rem_10rem]">
        <div>
          <label htmlFor="rev-amount" className="label">Amount</label>
          <input id="rev-amount" name="amount" required inputMode="decimal" className="input num" />
        </div>
        <div>
          <label htmlFor="rev-cur" className="label">Currency</label>
          <select id="rev-cur" name="currency" defaultValue={currency} className="input">
            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="rev-on" className="label">Received</label>
          <input id="rev-on" name="receivedOn" type="date" required defaultValue={today} className="input" />
        </div>
        <div>
          <label htmlFor="rev-kind" className="label">Kind</label>
          <select id="rev-kind" name="kind" defaultValue="subscription" className="input">
            <option value="subscription">Subscription</option>
            <option value="one_off">One-off sale</option>
          </select>
        </div>
      </div>
      <div className="mt-3 flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor="rev-note" className="label">Note <span className="font-normal text-faint">(optional)</span></label>
          <input id="rev-note" name="note" className="input" placeholder="October subscriptions, 12 customers" />
        </div>
        <SubmitButton pendingText="Saving…">Record income</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function RevenueList({ rows }: { rows: ProjectRevenue[] }) {
  if (!rows.length) return <EmptyState compact title="No income yet.">Add sales or subscriptions with <strong>Record income</strong>.</EmptyState>;
  return (
    <ul>
      {rows.map((r) => (
        <li key={r.id} className="group flex items-center gap-3 border-b border-line py-2.5 last:border-b-0">
          <div className="min-w-0 flex-1">
            <p className="num font-semibold">{formatMoney(r.amount, r.currency)}</p>
            <p className="truncate text-[13px] text-muted">
              {formatDay(r.receivedOn)} · {r.kind === "subscription" ? "Subscription" : "One-off"}
              {r.note ? ` · ${r.note}` : ""}
            </p>
          </div>
          <UndoDelete label={`Delete income of ${formatMoney(r.amount, r.currency)}`} what="Income" remove={() => deleteRevenue(r.id)} restore={restoreRevenue} />
        </li>
      ))}
    </ul>
  );
}
