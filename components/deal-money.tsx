import type { TenantScope } from "@/lib/scope";
import type { Deal } from "@/lib/db/schema";
import { getDealMoney } from "@/lib/data-money";
import { countLabel } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { convert } from "@/lib/money";
import { ExpenseForm, MilestoneForm, PaymentForm, RetainerForm } from "./money-forms";
import { ProgressMeter } from "./progress-meter";
import { FigureStrip } from "./ui/figure";
import { BillingMain, BillingSide, Card, ExpenseList, planGap, planSplitter } from "./projects/project-money";
import { MoneyActions } from "./projects/money-actions";

/**
 * A lead's money, for the rare lead billed before it's won (a deposit). The
 * same screen as a project's Money tab: numbers, one action bar, billing on
 * the left, what came in and went out on the right.
 */
export async function DealMoney({ deal, scope, today }: { deal: Deal; scope: TenantScope; today: string }) {
  const billing = await getDealMoney(scope, deal.id, today);
  const cur = deal.currency;
  const m = (n: number) => formatMoney(Math.round(n), cur);
  const inLead = (amount: number, currency: string) => convert(amount, currency, cur, billing.profile.rates);

  const open = billing.invoices.filter((i) => ["sent", "partial", "overdue"].includes(i.state));
  const late = open.filter((i) => i.state === "overdue").length;
  const invoiced = billing.invoices.filter((i) => i.state !== "void").reduce((s, i) => s + inLead(i.total, i.currency), 0);
  const waiting = open.reduce((s, i) => s + inLead(i.total - i.paid, i.currency), 0);
  const received = billing.payments.reduce((s, p) => s + inLead(p.amount, p.currency), 0);
  const spent = billing.expenses.reduce((s, e) => s + inLead(e.amount, e.currency), 0);
  const quote = deal.budgetMax ?? deal.budgetMin;

  return (
    <div className="space-y-10">
      <section aria-label="Money at a glance" className="sheet space-y-5 p-5">
        <FigureStrip
          boxed={false}
          figures={[
            { label: "Quote", value: quote != null ? m(quote) : "Not set" },
            { label: "Invoiced", value: m(invoiced) },
            { label: "Received", value: m(received), tone: "good" },
            {
              label: "Waiting",
              value: m(waiting),
              sub: late ? `${countLabel(late, "invoice")} late` : open.length ? `${open.length} open` : "Nothing open",
              tone: late ? "late" : waiting > 0 ? "due" : undefined,
            },
            { label: "Expenses", value: m(spent) },
          ]}
        />
        {quote ? (
          <div>
            <ProgressMeter value={Math.min(received, quote)} max={quote} label="Share of the quote received" tone={received >= quote ? "good" : "primary"} />
            <p className="num mt-1 text-[12.5px] text-muted">{Math.round(Math.min(received / quote, 1) * 100)}% of the quote received</p>
          </div>
        ) : null}
        <div className="border-t border-line pt-4">
          <MoneyActions
            dealId={deal.id}
            forms={{
              payment: <PaymentForm dealId={deal.id} currency={cur} today={today} idPrefix="lead-pay" />,
              milestone: <MilestoneForm dealId={deal.id} currency={cur} {...planGap(billing, quote)} />,
              plan: quote ? planSplitter(deal, billing, quote) : undefined,
              retainer: <RetainerForm dealId={deal.id} currency={cur} today={today} />,
              expense: <ExpenseForm today={today} currency={cur} dealId={deal.id} />,
            }}
          />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-10">
          <BillingMain deal={deal} billing={billing} price={quote} />
        </div>
        <aside className="min-w-0 space-y-8">
          <BillingSide deal={deal} billing={billing} today={today} />
          <Card title="Expenses">
            <ExpenseList rows={billing.expenses} />
          </Card>
        </aside>
      </div>
    </div>
  );
}
