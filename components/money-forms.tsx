import { recordPayment, saveExpense, saveMilestone, saveRetainer } from "@/app/actions/money";
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from "@/lib/money";
import { CURRENCIES } from "@/lib/stages";
import { formatMoney } from "@/lib/format";
import { ActionForm, SubmitButton } from "./action-form";
import { ContextPicker } from "./context-picker";
import type { ContextOptions } from "@/lib/work-context";

function CurrencySelect({ id, value }: { id: string; value: string }) {
  return (
    <select id={id} name="currency" defaultValue={value} className="input">
      {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
    </select>
  );
}

export function PaymentForm({
  dealId,
  currency,
  today,
  invoiceId,
  retainerId,
  suggested,
  idPrefix = "pay",
}: {
  dealId: string;
  currency: string;
  today: string;
  invoiceId?: string;
  retainerId?: string;
  suggested?: number;
  idPrefix?: string;
}) {
  return (
    <ActionForm action={recordPayment} resetOnSuccess successText="Payment recorded" successFace="won" className="space-y-3">
      <input type="hidden" name="dealId" value={dealId} />
      {invoiceId && <input type="hidden" name="invoiceId" value={invoiceId} />}
      {retainerId && <input type="hidden" name="retainerId" value={retainerId} />}
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <div>
          <label htmlFor={`${idPrefix}-amount`} className="label">Amount received</label>
          <input id={`${idPrefix}-amount`} name="amount" inputMode="decimal" required defaultValue={suggested ? String(suggested) : ""} className="input num" />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-currency`} className="label">Currency</label>
          {invoiceId ? (
            <>
              <input type="hidden" name="currency" value={currency} />
              <p id={`${idPrefix}-currency`} className="input bg-sunken">{currency}</p>
            </>
          ) : (
            <CurrencySelect id={`${idPrefix}-currency`} value={currency} />
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor={`${idPrefix}-on`} className="label">Received on</label>
          <input id={`${idPrefix}-on`} name="paidOn" type="date" required defaultValue={today} className="input" />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-method`} className="label">Method</label>
          <select id={`${idPrefix}-method`} name="method" defaultValue="" className="input">
            <option value="">Choose…</option>
            {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-note`} className="label">Note</label>
        <input id={`${idPrefix}-note`} name="note" className="input" placeholder="Reference, who paid…" />
      </div>
      <SubmitButton pendingText="Saving…">Record payment</SubmitButton>
    </ActionForm>
  );
}

export function MilestoneForm({
  dealId,
  currency,
  suggested,
  price,
}: {
  dealId: string;
  currency: string;
  /** What the plan is still missing of the price, to start from. */
  suggested?: number;
  price?: number;
}) {
  return (
    <ActionForm action={saveMilestone} resetOnSuccess successText="Added to the payment plan" className="space-y-2">
      <input type="hidden" name="dealId" value={dealId} />
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-36 flex-[2]">
          <label htmlFor="ms-label" className="label">Milestone</label>
          <input id="ms-label" name="label" required placeholder="Deposit" className="input" />
        </div>
        <div className="min-w-28 flex-1">
          <label htmlFor="ms-amount" className="label">Amount ({currency})</label>
          <input id="ms-amount" name="amount" inputMode="decimal" required defaultValue={suggested ? String(suggested) : ""} className="input num" />
        </div>
        <div>
          <label htmlFor="ms-due" className="label">Due</label>
          <input id="ms-due" name="dueDate" type="date" className="input" />
        </div>
        <SubmitButton>Add</SubmitButton>
      </div>
      {price ? (
        <p className="hint num">
          {suggested
            ? `${formatMoney(suggested, currency)} of the ${formatMoney(price, currency)} price isn't in the plan yet (${Math.round((suggested / price) * 100)}%).`
            : `The plan already covers the ${formatMoney(price, currency)} price.`}
        </p>
      ) : null}
    </ActionForm>
  );
}

export function RetainerForm({ dealId, currency, today }: { dealId: string; currency: string; today: string }) {
  return (
    <ActionForm action={saveRetainer} resetOnSuccess successText="Retainer added" className="space-y-3">
      <input type="hidden" name="dealId" value={dealId} />
      <div>
        <label htmlFor="ret-label" className="label">What it covers</label>
        <input id="ret-label" name="label" required placeholder="Hosting and maintenance" className="input" />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_auto]">
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="ret-amount" className="label">Amount</label>
          <input id="ret-amount" name="amount" inputMode="decimal" required className="input num" />
        </div>
        <div>
          <label htmlFor="ret-currency" className="label">Currency</label>
          <CurrencySelect id="ret-currency" value={currency} />
        </div>
        <div>
          <label htmlFor="ret-interval" className="label">Every</label>
          <select id="ret-interval" name="interval" defaultValue="monthly" className="input">
            <option value="monthly">Month</option>
            <option value="yearly">Year</option>
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="ret-next" className="label">Next payment due</label>
        <input id="ret-next" name="nextDueDate" type="date" required defaultValue={today} className="input" />
      </div>
      <SubmitButton pendingText="Saving…">Add retainer</SubmitButton>
    </ActionForm>
  );
}

export function ExpenseForm({
  today,
  currency,
  dealId,
  projectId,
  options,
}: {
  today: string;
  currency: string;
  dealId?: string;
  projectId?: string;
  /** Offer charging it to one of these projects or deals. */
  options?: ContextOptions;
}) {
  return (
    <ActionForm action={saveExpense} resetOnSuccess successText="Expense added" className="space-y-3">
      {dealId && <input type="hidden" name="dealId" value={dealId} />}
      {projectId && <input type="hidden" name="projectId" value={projectId} />}
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
        <div>
          <label htmlFor="exp-label" className="label">Expense</label>
          <input id="exp-label" name="label" required placeholder="Domain renewal" className="input" />
        </div>
        <div>
          <label htmlFor="exp-cat" className="label">Category</label>
          <select id="exp-cat" name="category" defaultValue="" className="input">
            <option value="">Choose…</option>
            {EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_auto]">
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="exp-amount" className="label">Amount</label>
          <input id="exp-amount" name="amount" inputMode="decimal" required className="input num" />
        </div>
        <div>
          <label htmlFor="exp-currency" className="label">Currency</label>
          <CurrencySelect id="exp-currency" value={currency} />
        </div>
        <div>
          <label htmlFor="exp-on" className="label">Date</label>
          <input id="exp-on" name="spentOn" type="date" required defaultValue={today} className="input" />
        </div>
      </div>
      {!dealId && !projectId && options && (
        <div>
          <label htmlFor="exp-context" className="label">For</label>
          <ContextPicker id="exp-context" options={options} emptyLabel="General business expense" />
        </div>
      )}
      <SubmitButton pendingText="Saving…">Add expense</SubmitButton>
    </ActionForm>
  );
}
