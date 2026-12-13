"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { saveInvoice } from "@/app/actions/money";
import type { Invoice } from "@/lib/db/schema";
import { formatMoney, parseAmount } from "@/lib/format";
import { asKind, lineAmount, round2, summarizeInvoice, type InvoiceKind, type PriorInvoice } from "@/lib/invoice-totals";
import { CURRENCIES } from "@/lib/stages";
import { ActionForm, SubmitButton } from "./action-form";

type Line = { description: string; quantity: string; unitPrice: string };

const KIND_LABEL: Record<InvoiceKind, string> = {
  standard: "Invoice",
  deposit: "Deposit invoice (acompte)",
  final: "Final invoice (solde)",
};

export function InvoiceEditor({ invoice, locked, previous }: { invoice: Invoice; locked: boolean; previous: PriorInvoice[] }) {
  const [lines, setLines] = useState<Line[]>(() =>
    invoice.lines.map((l) => ({ description: l.description, quantity: String(l.quantity), unitPrice: String(l.unitPrice) })),
  );
  const [currency, setCurrency] = useState(invoice.currency);
  const [kind, setKind] = useState<InvoiceKind>(asKind(invoice.kind));
  const [projectTotal, setProjectTotal] = useState(invoice.projectTotal != null ? String(invoice.projectTotal) : "");

  const parsed = lines.map((l) => ({
    description: l.description,
    quantity: parseAmount(l.quantity) ?? 0,
    unitPrice: parseAmount(l.unitPrice) ?? 0,
  }));
  const total = round2(parsed.reduce((s, l) => s + (lineAmount(l) || 0), 0));
  const project = parseAmount(projectTotal);
  const summary = summarizeInvoice({ kind, total, projectTotal: project && project > 0 ? project : null, paid: 0, previous });
  const update = (i: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <ActionForm action={saveInvoice} successText="Invoice saved" className="space-y-5">
      <input type="hidden" name="id" value={invoice.id} />
      <input type="hidden" name="lines" value={JSON.stringify(parsed)} />
      <fieldset disabled={locked} className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="inv-kind" className="label">Type</label>
            <select id="inv-kind" name="kind" value={kind} onChange={(e) => setKind(asKind(e.target.value))} className="input">
              {(Object.keys(KIND_LABEL) as InvoiceKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
          </div>
          {kind !== "standard" && (
            <div>
              <label htmlFor="inv-project" className="label">Project total</label>
              <input
                id="inv-project"
                name="projectTotal"
                inputMode="decimal"
                value={projectTotal}
                onChange={(e) => setProjectTotal(e.target.value)}
                className="input num"
                placeholder="The whole project's price"
              />
            </div>
          )}
        </div>
        {kind === "deposit" && summary.depositShare !== null && (
          <p className="num rounded-lg bg-tint px-3 py-2 text-[13px] text-muted">
            This deposit is {Math.round(summary.depositShare * 1000) / 10} % of the {formatMoney(project ?? 0, currency)} project.
          </p>
        )}
        {kind === "final" && summary.recap && (
          <p className={`num rounded-lg px-3 py-2 text-[13px] ${summary.recap.mismatch ? "bg-late-soft text-late" : "bg-tint text-muted"}`}>
            {formatMoney(summary.recap.projectTotal, currency)} project
            {summary.recap.previous.length
              ? ` − ${formatMoney(summary.recap.previousTotal, currency)} in ${summary.recap.previous.length} earlier deposit${summary.recap.previous.length > 1 ? "s" : ""} (${summary.recap.previous.map((p) => p.number).join(", ")})`
              : ", no earlier deposits"}
            {" "}= {formatMoney(summary.recap.expectedBalance, currency)} balance.
            {summary.recap.mismatch && ` This invoice totals ${formatMoney(total, currency)}, so the recap on the PDF won't add up.`}
          </p>
        )}
        {kind === "final" && !summary.recap && (
          <p className="rounded-lg bg-tint px-3 py-2 text-[13px] text-muted">Add the project total to print a recap of earlier deposits on the invoice.</p>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&>div]:min-w-0">
          <div>
            <label htmlFor="inv-issue" className="label">Issue date</label>
            <input id="inv-issue" name="issueDate" type="date" required defaultValue={invoice.issueDate} className="input" />
          </div>
          <div>
            <label htmlFor="inv-due" className="label">Due date</label>
            <input id="inv-due" name="dueDate" type="date" defaultValue={invoice.dueDate ?? ""} className="input" />
          </div>
          <div>
            <label htmlFor="inv-lang" className="label">Language</label>
            <select id="inv-lang" name="language" defaultValue={invoice.language} className="input">
              <option value="fr">French</option>
              <option value="en">English</option>
            </select>
          </div>
          <div>
            <label htmlFor="inv-cur" className="label">Currency</label>
            <select id="inv-cur" name="currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className="input">
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
        </div>

        <div>
          <div className="mb-1 hidden grid-cols-[1fr_80px_140px_120px_32px] gap-2 text-[13px] font-medium text-muted sm:grid">
            <span>Description</span>
            <span className="text-right">Qty</span>
            <span className="text-right">Unit price</span>
            <span className="text-right">Amount</span>
          </div>
          <ul className="space-y-2">
            {lines.map((line, i) => (
              // Phones: a small card per line, description on top, then Qty, Unit price and its amount.
              <li key={i} className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-center gap-2 max-sm:rounded-xl max-sm:border max-sm:border-line max-sm:p-2 sm:grid-cols-[1fr_80px_140px_120px_32px]">
                <label className="sr-only" htmlFor={`l-d-${i}`}>Description</label>
                <textarea
                  id={`l-d-${i}`}
                  rows={1}
                  value={line.description}
                  onChange={(e) => update(i, { description: e.target.value })}
                  className="input col-span-3 min-h-0 sm:col-span-1"
                  placeholder="What you delivered"
                />
                <label className="sr-only" htmlFor={`l-q-${i}`}>Quantity</label>
                <input id={`l-q-${i}`} inputMode="decimal" placeholder="Qty" value={line.quantity} onChange={(e) => update(i, { quantity: e.target.value })} className="input num text-right" />
                <label className="sr-only" htmlFor={`l-p-${i}`}>Unit price</label>
                <input id={`l-p-${i}`} inputMode="decimal" placeholder="Unit price" value={line.unitPrice} onChange={(e) => update(i, { unitPrice: e.target.value })} className="input num text-right" />
                <span className="num self-center text-right max-sm:order-last max-sm:col-span-3 max-sm:text-[13px] max-sm:text-muted">
                  {formatMoney(parsed[i].quantity * parsed[i].unitPrice || 0, currency)}
                </span>
                {!locked && (
                  <button
                    type="button"
                    onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                    disabled={lines.length === 1}
                    aria-label={`Remove line ${i + 1}`}
                    className="btn btn-ghost px-1.5 disabled:opacity-30"
                  >
                    <X size={14} />
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center justify-between">
            {locked ? (
              <span />
            ) : (
              <button
                type="button"
                onClick={() => setLines((ls) => [...ls, { description: "", quantity: "1", unitPrice: "" }])}
                className="btn btn-ghost"
              >
                <Plus size={14} aria-hidden /> Add line
              </button>
            )}
            <p className="text-lg font-semibold">
              Total <span className="num ml-2">{formatMoney(total, currency)}</span>
            </p>
          </div>
        </div>

        <div>
          <label htmlFor="inv-notes" className="label">Note on the invoice</label>
          <textarea id="inv-notes" name="notes" rows={2} defaultValue={invoice.notes ?? ""} className="input" placeholder="Thanks for your trust." />
        </div>
      </fieldset>
      {!locked && <SubmitButton pendingText="Saving…">Save invoice</SubmitButton>}
    </ActionForm>
  );
}
