import type { TenantScope } from "@/lib/scope";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, CreditCard, Pause, Play, SlidersHorizontal } from "lucide-react";
import type { Deal, Expense, Retainer } from "@/lib/db/schema";
import type { ProjectDetails } from "@/lib/data-projects";
import { getDealMoney, getProjectRecurring } from "@/lib/data-money";
import { getSettings } from "@/lib/data-docs";
import { formatDay } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { convert, inDzd, type Rates } from "@/lib/money";
import { deleteExpense, deletePayment, removeRetainer, restoreExpense, restorePayment, restoreRetainer, setRetainerActive } from "@/app/actions/money";
import { ExpenseForm, MilestoneForm, PaymentForm, RetainerForm } from "../money-forms";
import { MarkPaidForm, RecurringForm } from "../recurring";
import { InvoiceBadge } from "../invoice-badge";
import { Pill } from "../ui/pill";
import { ProgressMeter } from "../progress-meter";
import { FigureStrip, type FigureData } from "../ui/figure";
import { EmptyState } from "../ui/empty-state";
import { ModalButton } from "../ui/modal";
import { Section } from "../ui/section";
import { UndoDelete } from "../ui/undo-delete";
import { MilestonePlan } from "./milestone-plan";
import { MoneyActions } from "./money-actions";
import { PlanSplitter } from "./plan-splitter";
import { RevenueForm, RevenueList } from "./revenue";


/**
 * A project's money on one screen: the numbers at the top, one bar to add
 * anything (forms open in modals), billing on the left, what came in and went
 * out on the right.
 */
export async function ProjectMoney({ details, jobDeals, scope, today }: { details: ProjectDetails; jobDeals: Deal[]; scope: TenantScope; today: string }) {
  const { project, health } = details;
  const cur = project.currency;
  const m = (n: number) => formatMoney(Math.round(n), cur);
  // One lead, one project: its billing is the project's billing.
  const deal = jobDeals[0];
  const [billing, own, settings] = await Promise.all([deal ? getDealMoney(scope, deal.id, today) : null, getProjectRecurring(scope, project.id), getSettings(scope)]);
  const { rates } = settings;
  const toProject = (amount: number, currency: string) => (billing ? convert(amount, currency, cur, billing.profile.rates) : amount);

  const invoices = billing?.invoices ?? [];
  const open = invoices.filter((i) => ["sent", "partial", "overdue"].includes(i.state));
  const invoiced = invoices.filter((i) => i.state !== "void").reduce((s, i) => s + toProject(i.total, i.currency), 0);
  const waiting = open.reduce((s, i) => s + toProject(i.total - i.paid, i.currency), 0);
  const late = open.filter((i) => i.state === "overdue").length;
  const received = health.clientPaid;
  const profit = received + health.revenue - health.spent;
  const price = project.price ?? (deal ? (deal.budgetMax ?? deal.budgetMin) : null);

  const figures: FigureData[] = deal
    ? [
        { label: "Price", value: price != null ? m(price) : "Not set" },
        { label: "Invoiced", value: m(invoiced) },
        { label: "Received", value: m(received), tone: "good" },
        { label: "Waiting", value: m(waiting), sub: late ? `${late} ${late === 1 ? "invoice" : "invoices"} late` : open.length ? `${open.length} open` : "Nothing open", tone: late ? "late" : waiting > 0 ? "due" : undefined },
        { label: "Profit", value: m(profit), sub: health.spent ? `after ${m(health.spent)} spent` : undefined, tone: profit < 0 ? "late" : undefined },
      ]
    : [
        { label: "Income", value: m(health.revenue), tone: "good" },
        { label: "Monthly recurring", value: health.mrr ? m(health.mrr) : "None", sub: health.mrr ? "last 30 days" : undefined },
        { label: "Spending", value: m(health.spent), sub: project.budget ? `of a ${m(project.budget)} limit` : undefined, tone: project.budget && health.spent > project.budget ? "late" : undefined },
        { label: "Profit", value: m(health.revenue - health.spent), tone: health.revenue - health.spent < 0 ? "late" : undefined },
      ];
  // The plan is in the lead's currency; the price may be in the project's.
  const planPrice = deal && billing && price != null ? convert(price, project.price != null ? cur : deal.currency, deal.currency, billing.profile.rates) : null;
  const forms = {
    expense: <ExpenseForm today={today} currency={cur} projectId={project.id} />,
    income: <RevenueForm projectId={project.id} currency={cur} today={today} />,
    recurring: <RecurringForm projectId={project.id} currency={cur} today={today} />,
    ...(deal && {
      payment: <PaymentForm dealId={deal.id} currency={deal.currency} today={today} idPrefix="pm-pay" />,
      milestone: <MilestoneForm dealId={deal.id} currency={deal.currency} {...planGap(billing, planPrice)} />,
      plan: billing && planPrice ? planSplitter(deal, billing, planPrice) : undefined,
      retainer: <RetainerForm dealId={deal.id} currency={deal.currency} today={today} />,
    }),
  };

  return (
    <div className="space-y-10">
      <section aria-label="Money at a glance" className="sheet space-y-5 p-5">
        <FigureStrip boxed={false} figures={figures} />
        {deal && price ? (
          <div>
            <ProgressMeter value={Math.min(received, price)} max={price} label="Share of the price received" tone={received >= price ? "good" : "primary"} />
            <p className="num mt-1 text-[12.5px] text-muted">{Math.round(Math.min(received / price, 1) * 100)}% of the price received</p>
          </div>
        ) : null}
        <div className="border-t border-line pt-4">
          <MoneyActions dealId={deal?.id} forms={forms} />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-10">
          {deal && billing ? (
            <>
              <BillingMain deal={deal} billing={billing} price={planPrice} />
            </>
          ) : (
            <Section title="Income" description={health.mrr > 0 ? `${m(health.mrr)} a month from subscriptions in the last 30 days.` : "Sales and subscriptions from this project."}>
              <RevenueList rows={details.revenue} />
            </Section>
          )}
        </div>

        <aside className="min-w-0 space-y-8">
          {deal && billing && <BillingSide deal={deal} billing={billing} today={today} />}

          {own.length > 0 && (
            <Card title={deal ? "Your recurring" : "Recurring"} description="Subscription income and the costs this project renews.">
              <RecurringList
                rows={own}
                rates={rates}
                today={today}
                pay={(r) => (
                  <ModalButton className="btn btn-ghost btn-sm" trigger={<><CreditCard size={13} aria-hidden /> {r.direction === "cost" ? "Mark paid" : "Record payment"}</>} title={`${r.direction === "cost" ? "Pay" : "Payment for"} ${r.label}`}>
                    <MarkPaidForm id={r.id} amount={r.amount} currency={r.currency} direction={r.direction} today={today} />
                  </ModalButton>
                )}
              />
            </Card>
          )}

          <Card title="Spending" description={project.budget ? `${m(health.spent)} of a ${m(project.budget)} limit` : undefined}>
            {project.budget ? (
              <ProgressMeter value={health.spent} max={project.budget} label="Spending limit used" tone={health.spent > project.budget ? "late" : "primary"} className="mb-3" />
            ) : null}
            <ExpenseList rows={details.expenses} rates={rates} />
          </Card>

          {deal && details.revenue.length > 0 && (
            <Card title="Other income" description="Not invoiced.">
              <RevenueList rows={details.revenue} />
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}

type Billing = Awaited<ReturnType<typeof getDealMoney>>;

/** What the plan is missing of the price, to pre-fill a new part with. */
export function planGap(billing: Billing | null, price: number | null) {
  if (!billing || !price) return {};
  const gap = Math.round((price - billing.milestones.reduce((s, x) => s + x.amount, 0)) * 100) / 100;
  return gap > 0 ? { suggested: gap, price } : { price };
}

/** The planner, set up with the price and the plan as it stands. */
export function planSplitter(deal: Deal, billing: Billing, price: number) {
  const part = (x: Billing["milestones"][number]) => ({ label: x.label, amount: x.amount, dueDate: x.dueDate });
  return (
    <PlanSplitter
      dealId={deal.id}
      currency={deal.currency}
      language={deal.language}
      price={price}
      billed={billing.milestones.filter((x) => x.invoiceId).map(part)}
      parts={billing.milestones.filter((x) => !x.invoiceId).map(part)}
      deadline={deal.deadline}
    />
  );
}

/** The billing flow, left column: the payment plan, then the invoices. */
export function BillingMain({ deal, billing, price }: { deal: Deal; billing: Billing; price: number | null }) {
  const { milestones, invoices } = billing;
  const planned = milestones.reduce((s, x) => s + x.amount, 0);
  const gap = price ? Math.round((price - planned) * 100) / 100 : 0;
  const planner = price ? planSplitter(deal, billing, price) : undefined;
  return (
    <>
      <Section id="plan" title="Payment plan" description="How the price is paid. Tick the parts to bill, then create the invoice.">
        {milestones.length ? (
          <MilestonePlan
            dealId={deal.id}
            rows={milestones.map((x) => {
              const inv = invoices.find((i) => i.id === x.invoiceId);
              return {
                id: x.id,
                label: x.label,
                amount: formatMoney(x.amount, deal.currency),
                due: x.dueDate ? formatDay(x.dueDate) : null,
                invoice: inv ? { id: inv.id, number: inv.number, state: inv.state } : null,
              };
            })}
            totals={price ? { planned: formatMoney(planned, deal.currency), price: formatMoney(price, deal.currency), gap, gapText: formatMoney(Math.abs(gap), deal.currency) } : null}
            planner={planner}
          />
        ) : (
          <EmptyState scene="invoices"
            compact
            title="No payment plan yet."
            action={
              planner && (
                <ModalButton className="btn btn-primary btn-sm" trigger={<><SlidersHorizontal size={14} aria-hidden /> Plan the payments</>} title="Plan the payments" size="lg">
                  {planner}
                </ModalButton>
              )
            }
          >
            {planner ? "Split the price into a deposit and later payments, by percentage or by amount." : <>Set a price, or add the parts one by one from <strong>More → Add to the payment plan</strong>.</>}
          </EmptyState>
        )}
      </Section>

      <Section title="Invoices">
        {invoices.length === 0 ? (
          <EmptyState compact title="No invoices yet.">Bill parts of the payment plan, or start a blank one from <strong>New invoice</strong>.</EmptyState>
        ) : (
          <div className="sheet relative overflow-x-auto">
            <table className="stack w-full text-left text-[14px]">
              <thead className="border-b border-line text-[12.5px] text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Invoice</th>
                  <th className="py-2 pr-3 font-medium">Due</th>
                  <th className="py-2 pr-3 text-right font-medium">Amount</th>
                  <th className="py-2 pr-3 text-right font-medium">Paid</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((i) => (
                  <tr key={i.id} className="group relative border-b border-line last:border-b-0 hover:bg-tint/60">
                    <td className="px-4 py-2.5">
                      <Link href={`/money/invoices/${i.id}`} className="num font-semibold whitespace-nowrap after:absolute after:inset-0 after:content-[''] group-hover:text-primary">{i.number}</Link>
                      <span className="num block text-[12.5px] text-muted">{formatDay(i.issueDate)}</span>
                    </td>
                    <td data-label="Due" className={`num py-2.5 pr-3 whitespace-nowrap ${i.state === "overdue" ? "font-medium text-late" : "text-muted"}`}>{i.dueDate ? formatDay(i.dueDate) : "—"}</td>
                    <td data-label="Amount" className="num py-2.5 pr-3 text-right font-medium whitespace-nowrap">{formatMoney(i.total, i.currency)}<InDzd amount={i.total} currency={i.currency} rates={billing.profile.rates} /></td>
                    <td data-label="Paid" className="num py-2.5 pr-3 text-right whitespace-nowrap text-muted">{i.paid ? formatMoney(i.paid, i.currency) : "—"}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        <InvoiceBadge state={i.state} />
                        <ArrowUpRight size={14} aria-hidden className="text-faint" />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}

/** What came in, right column: payments, then retainers. */
export function BillingSide({ deal, billing, today }: { deal: Deal; billing: Billing; today: string }) {
  return (
    <>
      <Card title="Payments received">
      {billing.payments.length === 0 ? (
        <p className="text-[13.5px] text-faint">Nothing received yet.</p>
      ) : (
        <ul>
          {billing.payments.map((p) => {
            const inv = p.invoiceId ? billing.invoices.find((i) => i.id === p.invoiceId) : undefined;
            return (
              <li key={p.id} className="group flex min-h-11 items-center gap-3 border-b border-line py-1.5 last:border-b-0">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2">
                    <span className="num font-semibold text-good">+{formatMoney(p.amount, p.currency)}</span>
                    <InDzd amount={p.amount} currency={p.currency} rates={billing.profile.rates} inline />
                    {inv ? (
                      <Link href={`/money/invoices/${inv.id}`} className="num text-[12.5px] text-muted hover:text-primary">{inv.number}</Link>
                    ) : !p.retainerId ? (
                      <span title="Not on an invoice. Apply it from the next invoice."><Pill tone="neutral" dot={false}>Credit</Pill></span>
                    ) : null}
                  </span>
                  <span className="num block truncate text-[12.5px] text-muted">
                    {formatDay(p.paidOn)}
                    {p.method ? ` · ${p.method}` : ""}
                    {p.note ? ` · ${p.note}` : ""}
                  </span>
                </span>
                <UndoDelete label={`Delete payment of ${formatMoney(p.amount, p.currency)}`} what="Payment" remove={deletePayment.bind(null, p.id)} restore={restorePayment} />
              </li>
            );
          })}
        </ul>
      )}
      </Card>

      {billing.retainers.length > 0 && (
        <Card title="Recurring" description="Maintenance and hosting billed while it runs.">
          <RecurringList
            rows={billing.retainers}
            rates={billing.profile.rates}
            today={today}
            pay={(r) => (
              <ModalButton className="btn btn-ghost btn-sm" trigger={<><CreditCard size={13} aria-hidden /> Record payment</>} title={`Payment for ${r.label}`}>
                <PaymentForm dealId={deal.id} currency={r.currency} today={today} retainerId={r.id} suggested={r.amount} idPrefix={`ret-${r.id}`} />
              </ModalButton>
            )}
          />
        </Card>
      )}

    </>
  );
}

/** Retainers and recurring items: amount, next due date, and how to pay, pause or delete each. */
export function RecurringList({ rows, rates, today, pay, context }: { rows: Retainer[]; rates?: Rates; today: string; pay: (r: Retainer) => ReactNode; context?: (r: Retainer) => ReactNode }) {
  return (
    <ul>
      {rows.map((r) => (
        <li key={r.id} className="border-b border-line py-2.5 last:border-b-0">
          <div className="flex gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{r.label}</p>
              <p className={`num text-[12.5px] ${!r.active ? "text-faint" : r.nextDueDate < today ? "font-medium text-late" : "text-muted"}`}>
                {r.active ? `${r.direction === "cost" ? "Renews" : "Next"} ${formatDay(r.nextDueDate)}${r.nextDueDate.slice(0, 4) !== today.slice(0, 4) ? ` ${r.nextDueDate.slice(0, 4)}` : ""}` : "Paused"}
                {r.category ? ` · ${r.category}` : ""}
              </p>
              {context && <p className="truncate text-[12.5px] text-muted">{context(r)}</p>}
            </div>
            <span className={`num text-right text-[13.5px] whitespace-nowrap ${r.direction === "cost" ? "" : "text-good"}`}>
              {r.direction === "cost" ? "−" : "+"}
              {formatMoney(r.amount, r.currency)} / {r.interval === "yearly" ? "year" : "month"}
              {rates && <InDzd amount={r.amount} currency={r.currency} rates={rates} per={r.interval === "yearly" ? "year" : "month"} />}
            </span>
          </div>
          <div className="mt-1.5 -ml-2 flex flex-wrap items-center gap-1">
            {r.active && pay(r)}
            <form action={setRetainerActive.bind(null, r.id, !r.active)}>
              <button className="btn btn-ghost btn-sm">
                {r.active ? <Pause size={13} aria-hidden /> : <Play size={13} aria-hidden />} {r.active ? "Pause" : "Resume"}
              </button>
            </form>
            <UndoDelete label={`Delete ${r.label}`} what={r.dealId ? "Retainer" : "Recurring item"} restore={restoreRetainer} remove={removeRetainer.bind(null, r.id)} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The same amount in dinars, from your rates in Settings, under (or beside) a foreign one. */
export function InDzd({ amount, currency, rates, per, inline }: { amount: number; currency: string; rates: Rates; per?: string; inline?: boolean }) {
  const text = inDzd(amount, currency, rates);
  if (!text) return null;
  return <span className={`num ${inline ? "" : "block "}text-[12px] font-normal text-muted`}>{text}{per ? ` / ${per}` : ""}</span>;
}

export function Card({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="sheet p-4">
      <h2 className="heading text-[15px]">{title}</h2>
      {description && <p className="mt-0.5 text-[12.5px] text-muted">{description}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

export function ExpenseList({ rows, rates }: { rows: Expense[]; rates?: Rates }) {
  if (!rows.length) return <p className="text-[13.5px] text-faint">No spending yet.</p>;
  return (
    <ul>
      {rows.map((e) => (
        <li key={e.id} className="group flex min-h-11 items-center gap-3 border-b border-line py-1.5 last:border-b-0">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{e.label}</span>
            <span className="num block text-[12.5px] text-muted">
              {formatDay(e.spentOn)}
              {e.category ? ` · ${e.category}` : ""}
            </span>
          </span>
          <span className="num text-right font-semibold whitespace-nowrap">
            {formatMoney(e.amount, e.currency)}
            {rates && <InDzd amount={e.amount} currency={e.currency} rates={rates} />}
          </span>
          <UndoDelete label={`Delete expense “${e.label}”`} what="Expense" remove={deleteExpense.bind(null, e.id)} restore={restoreExpense} />
        </li>
      ))}
    </ul>
  );
}
