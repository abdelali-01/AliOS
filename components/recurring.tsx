"use client";

import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { markRecurringPaid, saveRetainer } from "@/app/actions/money";
import { EXPENSE_CATEGORIES } from "@/lib/money";
import { CURRENCIES } from "@/lib/stages";
import { ActionForm, SubmitButton } from "./action-form";

type Direction = "income" | "cost";

const DIRECTIONS: { value: Direction; label: string; hint: string; Icon: typeof ArrowUpRight }[] = [
  { value: "cost", label: "Money out", hint: "A domain, hosting or tool you pay for", Icon: ArrowUpRight },
  { value: "income", label: "Money in", hint: "Subscribers or a plan paying one of your projects", Icon: ArrowDownLeft },
];

/**
 * A recurring item of your own, with no client behind it. Costs can stand
 * alone; income belongs to a project, where it's recorded once it's paid.
 */
export function RecurringForm({
  projectId,
  projects,
  currency,
  today,
}: {
  /** Fixed project, when added from a project's Money tab. */
  projectId?: string;
  /** Projects to pick from, when added from the Money page. */
  projects?: { id: string; name: string }[];
  currency: string;
  today: string;
}) {
  const [direction, setDirection] = useState<Direction>("cost");
  const cost = direction === "cost";

  return (
    <ActionForm action={saveRetainer} resetOnSuccess successText="Recurring item added" className="space-y-3">
      {projectId && <input type="hidden" name="projectId" value={projectId} />}
      <fieldset>
        <legend className="label">Direction</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {DIRECTIONS.map(({ value, label, hint, Icon }) => (
            <label
              key={value}
              className={`flex min-h-11 cursor-pointer flex-col gap-0.5 rounded-xl border p-3 transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-primary/30 ${
                direction === value ? "border-primary bg-primary/5" : "border-line hover:border-line-strong"
              }`}
            >
              <span className="flex items-center gap-2">
                <input type="radio" name="direction" value={value} checked={direction === value} onChange={() => setDirection(value)} className="accent-[var(--primary)]" />
                <Icon size={15} aria-hidden className={value === "income" ? "text-good" : "text-muted"} />
                <span className="font-semibold">{label}</span>
              </span>
              <span className="text-[12.5px] leading-snug text-muted">{hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="rec-label" className="label">What it is</label>
        <input id="rec-label" name="label" required placeholder={cost ? "Domain example.com" : "Pro plan subscribers"} className="input" />
      </div>

      {projects && (
        <div>
          <label htmlFor="rec-project" className="label">
            Project {cost && <span className="font-normal text-faint">(optional)</span>}
          </label>
          <select id="rec-project" name="projectId" required={!cost} defaultValue="" className="input">
            <option value="">{cost ? "Not linked" : "Pick a project"}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {!cost && <p className="hint mt-1">Each payment is recorded as this project&apos;s income.</p>}
        </div>
      )}

      {cost && (
        <div>
          <label htmlFor="rec-category" className="label">Category</label>
          <select id="rec-category" name="category" defaultValue="Domain" className="input">
            {EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_auto]">
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="rec-amount" className="label">Amount</label>
          <input id="rec-amount" name="amount" inputMode="decimal" required className="input num" />
        </div>
        <div>
          <label htmlFor="rec-currency" className="label">Currency</label>
          <select id="rec-currency" name="currency" defaultValue={currency} className="input">
            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="rec-interval" className="label">Every</label>
          <select id="rec-interval" name="interval" defaultValue={cost ? "yearly" : "monthly"} key={direction} className="input">
            <option value="monthly">Month</option>
            <option value="yearly">Year</option>
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="rec-next" className="label">{cost ? "Next renewal" : "Next payment due"}</label>
        <input id="rec-next" name="nextDueDate" type="date" required defaultValue={today} className="input" />
      </div>
      <SubmitButton pendingText="Saving…">Add recurring item</SubmitButton>
    </ActionForm>
  );
}

/** One period of your own recurring item, paid: becomes an expense or project income. */
export function MarkPaidForm({ id, amount, currency, direction, today }: { id: string; amount: number; currency: string; direction: string; today: string }) {
  const cost = direction === "cost";
  return (
    <ActionForm action={markRecurringPaid} successText={cost ? "Added to expenses" : "Income recorded"} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor={`paid-amount-${id}`} className="label">
            {cost ? "Amount paid" : "Amount received"} <span className="font-normal text-faint">({currency})</span>
          </label>
          <input id={`paid-amount-${id}`} name="amount" inputMode="decimal" required defaultValue={String(amount)} className="input num" />
        </div>
        <div>
          <label htmlFor={`paid-on-${id}`} className="label">On</label>
          <input id={`paid-on-${id}`} name="paidOn" type="date" required defaultValue={today} className="input" />
        </div>
      </div>
      <p className="hint">{cost ? "It's added to your expenses, and the next renewal moves on." : "It's added to the project's income, and the next due date moves on."}</p>
      <SubmitButton pendingText="Saving…">{cost ? "Mark paid" : "Record it"}</SubmitButton>
    </ActionForm>
  );
}
