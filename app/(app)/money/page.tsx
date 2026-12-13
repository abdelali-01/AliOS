import { Suspense } from "react";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { contextOptions } from "@/lib/links";
import { getMoneyInsights } from "@/lib/data-money";
import { formatDuration, getProjectRates } from "@/lib/data-time";
import { PERIODS, currenciesWithoutRate, parsePeriod, recurringHref } from "@/lib/money";
import { formatDay, relativeDay, todayISO, countLabel } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { createInvoice, deleteExpense, deletePayment, restoreExpense, restorePayment } from "@/app/actions/money";
import { ExpenseForm, PaymentForm } from "@/components/money-forms";
import { MarkPaidForm, RecurringForm } from "@/components/recurring";
import { InDzd, RecurringList } from "@/components/projects/project-money";
import { ForecastChart, MonthlyChart, RankedBars } from "@/components/money-charts";
import { forecastTotal } from "@/lib/money-forecast";
import { InvoiceBadge } from "@/components/invoice-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, Section } from "@/components/ui/section";
import { UndoDelete } from "@/components/ui/undo-delete";
import { Page } from "@/components/ui/page";
import { Segmented } from "@/components/ui/segmented";
import { FigureStrip, type FigureData } from "@/components/ui/figure";
import { ModalButton } from "@/components/ui/modal";
import { CreditCard, Plus } from "lucide-react";
import { ListSkeleton } from "@/components/ui/skeletons";
import { Face } from "@/components/face";

export const metadata = { title: "Money" };

const TABS = [
  ["overview", "Insights"],
  ["invoices", "Invoices"],
  ["payments", "Payments"],
  ["expenses", "Expenses"],
  ["retainers", "Recurring"],
] as const;

export default function MoneyPage({ searchParams }: PageProps<"/money">) {
  return (
    <Page>
      <PageHeader title="Money" description="How much came in, what it cost, and what's coming. Invoices and payments are created from a project's Money tab." />
      <Suspense fallback={<ListSkeleton />}>
        <Money searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

const th = "px-4 py-2.5 text-[13px] font-medium text-muted";

async function Money({ searchParams }: Pick<PageProps<"/money">, "searchParams">) {
  const { scope } = await requireWorkspace();
  const { tab: raw, period: rawPeriod } = await searchParams;
  const tab = TABS.some(([k]) => k === raw) ? (raw as string) : "overview";
  const period = parsePeriod(rawPeriod);
  const today = todayISO();
  const [o, options, projectRates] = await Promise.all([
    getMoneyInsights(scope, today, period),
    contextOptions(scope),
    tab === "overview" ? getProjectRates(scope, new Date()) : Promise.resolve([]),
  ]);
  const m = (n: number) => formatMoney(Math.round(n), o.base);
  const periodInfo = PERIODS.find((p) => p.key === period)!;
  // Sure: invoiced, recurring and agreed work. Leads are only likely.
  const sure = o.forecast.months.reduce((s, f) => s + f.invoices + f.retainers + f.booked, 0);
  const estimate = o.forecast.months.reduce((s, f) => s + f.pipeline, 0);
  const later = forecastTotal(o.forecast.later);
  const t = o.totals;
  const rates = o.profile.rates;

  const addExpense = (
    <ModalButton className="btn btn-primary" trigger={<><Plus size={15} aria-hidden /> Add expense</>} title="Add an expense" description="Hosting, domains, tools, ads: anything the business pays for.">
      <ExpenseForm today={today} currency={o.base} options={options} />
    </ModalButton>
  );
  const addRecurring = (
    <ModalButton className="btn btn-primary" trigger={<><Plus size={15} aria-hidden /> Add recurring item</>} title="Add a recurring item" description="A domain, hosting or tool you renew, or subscription income from one of your projects." size="lg">
      <RecurringForm today={today} currency={o.base} projects={options.projects} />
    </ModalButton>
  );
  const incoming = o.retainers.filter((r) => r.retainer.direction !== "cost");
  const outgoing = o.retainers.filter((r) => r.retainer.direction === "cost");
  const incomingDue = o.retainersDue.filter((r) => r.retainer.direction !== "cost").length;
  const outgoingDue = o.retainersDue.length - incomingDue;
  const recurringContext = new Map(o.retainers.map((r) => [r.retainer.id, r.dealTitle ?? r.projectName ?? null]));

  const noRate = currenciesWithoutRate(
    [...o.invoices.map((i) => i.currency), ...o.payments.map((p) => p.payment.currency), ...o.expenses.map((e) => e.expense.currency), ...o.retainers.map((r) => r.retainer.currency)],
    o.base,
    rates,
  );

  return (
    <>
      {noRate.length > 0 && (
        <p role="alert" className="mb-6 rounded-xl bg-due-soft px-4 py-3 text-[13.5px] font-medium text-due">
          No exchange rate saved for {noRate.join(", ")}, so those amounts aren&apos;t in the totals below.{" "}
          <Link href="/settings/invoicing" className="underline">Add the rate</Link>
        </p>
      )}
      {/* Right now: independent of the period. */}
      <div data-tour="money-figures">
      <FigureStrip
        className="mb-8"
        figures={[
          {
            label: "Waiting to be paid",
            value: m(o.outstanding),
            sub: o.overdue.length > 0 ? `${countLabel(o.overdue.length, "invoice")} late` : "Nothing late",
            tone: o.overdue.length > 0 ? "late" : undefined,
            href: o.overdue.length > 0 ? "/money?tab=invoices" : undefined,
          },
          {
            label: "Recurring per month",
            value: m(o.mrr),
            sub: incomingDue ? `${incomingDue} due this week` : countLabel(incoming.filter((r) => r.retainer.active).length, "active retainer"),
          },
          {
            label: "Recurring costs per month",
            value: m(o.recurringCosts),
            sub: outgoingDue ? `${outgoingDue} due this week` : countLabel(outgoing.filter((r) => r.retainer.active).length, "renewal"),
            tone: outgoingDue ? "due" : undefined,
            href: "/money?tab=retainers",
          },
          { label: "Expected in the next 3 months", value: m(sure), sub: `+ ${m(estimate)} likely from the pipeline${later >= 0.5 ? ` · ${m(later)} later` : ""}` },
        ]}
      />
      </div>

      <nav aria-label="Money sections" className="tabs mb-8">
        {TABS.map(([k, label]) => (
          <Link key={k} href={k === "overview" ? "/money" : `/money?tab=${k}`} aria-current={k === tab ? "page" : undefined} scroll={false} className="tab">
            {label}
          </Link>
        ))}
      </nav>

      {tab === "overview" && (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <h2 className="heading">{periodInfo.label}</h2>
            <Segmented
              label="Period"
              items={PERIODS.map((p) => ({ href: p.key === "6m" ? "/money" : `/money?period=${p.key}`, label: p.short, title: p.label, current: p.key === period }))}
            />
          </div>

          <FigureStrip
            className="mb-12"
            figures={[
              kpi({ label: "Received", value: m(t.received.now), change: t.received, months: o.months.length }),
              kpi({ label: "Expenses", value: m(t.spent.now), change: t.spent, months: o.months.length, lowerIsBetter: true }),
              kpi({ label: "Profit", value: m(t.profit.now), change: t.profit, months: o.months.length, negative: t.profit.now < 0 }),
              kpi({ label: "Margin", value: t.received.now ? `${Math.round(t.margin.now)}%` : "—", change: t.margin, months: o.months.length, points: true }),
              kpi({ label: "Average per month", value: m(t.perMonth.now), change: t.perMonth, months: o.months.length }),
            ]}
          />

          <div className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="space-y-12">
              <Section title="Received vs expenses" description="Per month. Select a month to see its net.">
                <MonthlyChart series={o.series} currency={o.base} />
              </Section>
              <Section title="Next 3 months" description="Invoices by due date, retainers, agreed project work by its payment plan or deadline, and open leads weighted by their chance of closing.">
                <ForecastChart forecast={o.forecast} currency={o.base} />
              </Section>
              <Section title="What each project paid per hour" description="Money received divided by hours logged, all time.">
                {projectRates.length === 0 ? (
                  <EmptyState compact title="Log time on a project">to see what it pays per hour.</EmptyState>
                ) : (
                  <ul>
                    {projectRates.map((r) => (
                      <li key={r.dealId} className="flex min-h-12 items-center gap-3 border-b border-line py-2 last:border-b-0">
                        <Link href={`/leads/${r.dealId}?tab=time`} className="min-w-0 flex-1 truncate font-medium hover:text-primary">{r.title}</Link>
                        <span className="num text-[13px] text-muted">{formatDuration(r.minutes)}</span>
                        <span className="num w-32 text-right font-semibold">
                          {r.receivedRate ? `${formatMoney(Math.round(r.receivedRate), r.currency)}/h` : <span className="font-normal text-faint">Nothing paid</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            </div>

            <div className="space-y-10">
              <Section title="Needs attention">
                {o.overdue.length === 0 && o.retainersDue.length === 0 ? (
                  <EmptyState compact title="All clear.">No overdue invoices, and nothing recurring due this week.</EmptyState>
                ) : (
                  <ul>
                    {o.overdue.map((i) => (
                      <li key={i.id} data-buddy-card={`invoice-${i.id}`}>
                        <Link href={`/money/invoices/${i.id}`} className="flex min-h-11 items-center justify-between gap-3 border-b border-line py-2 hover:bg-tint/60">
                          <span className="flex min-w-0 items-center gap-2"><Face state="concerned" size={20} /><span className="min-w-0 truncate"><span className="num font-semibold">{i.number}</span> <span className="text-muted">{i.dealTitle}</span></span></span>
                          <span className="num shrink-0 text-[13px] font-medium text-late">{formatMoney(i.total - i.paid, i.currency)}, due {relativeDay(i.dueDate!, today)}<InDzd amount={i.total - i.paid} currency={i.currency} rates={rates} /></span>
                        </Link>
                      </li>
                    ))}
                    {o.retainersDue.map(({ retainer: r, dealTitle, projectName }) => (
                      <li key={r.id}>
                        <Link href={recurringHref(r)} className="flex min-h-11 items-center justify-between gap-3 border-b border-line py-2 hover:bg-tint/60">
                          <span className="min-w-0 truncate">
                            <span className="font-semibold">{r.direction === "cost" ? `Renew ${r.label}` : r.label}</span> <span className="text-muted">{dealTitle ?? projectName}</span>
                          </span>
                          <span className={`num shrink-0 text-[13px] font-medium ${r.nextDueDate < today ? "text-late" : "text-due"}`}>
                            {formatMoney(r.amount, r.currency)}, {relativeDay(r.nextDueDate, today)}
                            <InDzd amount={r.amount} currency={r.currency} rates={rates} />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>

              <Section title="Client health" description="For the selected period.">
                <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
                  <div>
                    <dt className="text-[13px] text-muted">Biggest client&apos;s share</dt>
                    <dd className={`num font-display text-[22px] font-semibold ${o.health.topShare > 50 ? "text-due" : ""}`}>
                      {o.health.topClient ? `${Math.round(o.health.topShare)}%` : "—"}
                    </dd>
                    {o.health.topClient && <dd className="truncate text-[12.5px] text-muted">{o.health.topClient}</dd>}
                  </div>
                  <div>
                    <dt className="text-[13px] text-muted">Average invoice</dt>
                    <dd className="num font-display text-[22px] font-semibold">{o.health.invoicesIssued ? m(o.health.avgInvoice) : "—"}</dd>
                    <dd className="text-[12.5px] text-muted">{o.health.invoicesIssued} issued</dd>
                  </div>
                  <div>
                    <dt className="text-[13px] text-muted">Average days to pay</dt>
                    <dd className="num font-display text-[22px] font-semibold">{o.health.avgDaysToPay ?? "—"}</dd>
                    <dd className="text-[12.5px] text-muted">from invoice to payment</dd>
                  </div>
                </dl>
                {o.health.topShare > 50 && (
                  <p className="mt-3 rounded-lg bg-due-soft px-3 py-2 text-[13px] text-due">
                    Over half your income comes from one client. Losing them would hurt; worth finding the next one.
                  </p>
                )}
                {o.health.daysToPay.length > 0 && (
                  <ul className="mt-4">
                    {o.health.daysToPay.map((c) => (
                      <li key={c.client} className="flex items-center justify-between gap-3 border-b border-line py-2 text-[13.5px] last:border-b-0">
                        <span className="truncate">{c.client}</span>
                        <span className={`num shrink-0 ${c.days > 30 ? "font-medium text-late" : "text-muted"}`}>
                          {c.days} {c.days === 1 ? "day" : "days"} to pay
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>

              <Section title="Received by client">
                <RankedBars rows={o.byClient} currency={o.base} empty="No payments in this period." />
              </Section>
              <Section title="Received by lead source" description="Which channels bring paying clients.">
                <RankedBars rows={o.bySource} currency={o.base} empty="No payments in this period." />
              </Section>
              <Section title="Expenses by category">
                <RankedBars rows={o.byCategory} currency={o.base} empty="No expenses in this period." />
              </Section>
            </div>
          </div>
          <p className="mt-10 text-[12.5px] text-faint">
            Totals in {o.base}. Other currencies use your rates in <Link href="/settings" className="underline underline-offset-2 hover:text-primary">Settings</Link>.
          </p>
        </>
      )}

      {tab === "invoices" && options.deals.length > 0 && <NewInvoice deals={options.deals} />}
      {tab === "invoices" &&
        (o.invoices.length === 0 ? (
          <EmptyState scene="invoices" title="No invoices yet">Create one above, or from a project&apos;s Money tab, straight from its payment plan.</EmptyState>
        ) : (
          <div className="sheet overflow-x-auto">
            <table className="stack w-full text-left">
              <thead className="border-b border-line">
                <tr>
                  <th className={th}>Number</th>
                  <th className={th}>Client</th>
                  <th className={th}>Issued</th>
                  <th className={th}>Due</th>
                  <th className={`${th} text-right`}>Total</th>
                  <th className={`${th} text-right`}>Paid</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {o.invoices.map((i) => (
                  <tr key={i.id} className="group relative border-b border-line last:border-b-0 hover:bg-tint/60">
                    <td className="num px-4 py-3 font-semibold"><Link href={`/money/invoices/${i.id}`} className="after:absolute after:inset-0 after:content-[''] group-hover:text-primary">{i.number}</Link></td>
                    <td className="px-4 py-3">{i.dealTitle}</td>
                    <td data-label="Issued" className="num px-4 py-3 text-muted">{formatDay(i.issueDate)}</td>
                    <td data-label="Due" className="num px-4 py-3 text-muted">{formatDay(i.dueDate)}</td>
                    <td data-label="Total" className="num px-4 py-3 text-right font-medium">{formatMoney(i.total, i.currency)}<InDzd amount={i.total} currency={i.currency} rates={rates} /></td>
                    <td data-label="Paid" className="num px-4 py-3 text-right text-muted">{i.paid ? formatMoney(i.paid, i.currency) : "—"}</td>
                    <td className="px-4 py-3"><InvoiceBadge state={i.state} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

      {tab === "payments" &&
        (o.payments.length === 0 ? (
          <EmptyState scene="invoices" title="No payments yet">Record payments from an invoice or a project&apos;s Money tab.</EmptyState>
        ) : (
          <div className="sheet overflow-x-auto">
            <table className="stack w-full text-left">
              <thead className="border-b border-line">
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>Client</th>
                  <th className={th}>Method</th>
                  <th className={th}>Note</th>
                  <th className={`${th} text-right`}>Amount</th>
                  <th className="w-12"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {o.payments.map(({ payment: p, dealTitle }) => (
                  <tr key={p.id} className="group relative border-b border-line last:border-b-0 hover:bg-tint/60">
                    <td className="num px-4 py-2 text-muted">{formatDay(p.paidOn)}</td>
                    <td className="cell-title px-4 py-2"><Link href={`/leads/${p.dealId}?tab=money`} className="font-medium after:absolute after:inset-0 after:content-[''] group-hover:text-primary">{dealTitle}</Link></td>
                    <td className="px-4 py-2 text-muted">{p.method}</td>
                    <td className="px-4 py-2 text-muted">{p.note}</td>
                    <td className="num px-4 py-2 text-right font-semibold text-good">+{formatMoney(p.amount, p.currency)}<InDzd amount={p.amount} currency={p.currency} rates={rates} /></td>
                    <td className="cell-action px-1 py-1">
                      <UndoDelete label={`Delete payment of ${formatMoney(p.amount, p.currency)}`} what="Payment" remove={deletePayment.bind(null, p.id)} restore={restorePayment} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

      {tab === "expenses" && (
        <div>
          {o.expenses.length > 0 && <div className="mb-4 flex justify-end">{addExpense}</div>}
          {o.expenses.length === 0 ? (
            <EmptyState scene="invoices" title="No expenses yet" action={addExpense}>Add hosting, domains, tools and subcontractors to see your real profit.</EmptyState>
          ) : (
            <div className="sheet overflow-x-auto">
              <table className="stack w-full text-left">
                <thead className="border-b border-line">
                  <tr>
                    <th className={th}>Date</th>
                    <th className={th}>Expense</th>
                    <th className={th}>Project</th>
                    <th className={`${th} text-right`}>Amount</th>
                    <th className="w-12"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {o.expenses.map(({ expense: e, dealTitle, projectName }) => (
                    <tr key={e.id} className="group relative border-b border-line last:border-b-0 hover:bg-tint/60">
                      <td className="num px-4 py-2 text-muted">{formatDay(e.spentOn)}</td>
                      <td className="cell-title px-4 py-2">
                        <span className="font-medium">{e.label}</span> {e.category && <span className="text-[12.5px] text-muted">{e.category}</span>}
                      </td>
                      <td data-label="Project" className="px-4 py-2 text-muted">{projectName ?? dealTitle ?? "General"}</td>
                      <td className="num px-4 py-2 text-right font-medium">−{formatMoney(e.amount, e.currency)}<InDzd amount={e.amount} currency={e.currency} rates={rates} /></td>
                      <td className="cell-action px-1 py-1">
                        <UndoDelete label={`Delete expense ${e.label}`} what="Expense" remove={deleteExpense.bind(null, e.id)} restore={restoreExpense} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === "retainers" &&
        (o.retainers.length === 0 ? (
          <EmptyState scene="invoices" title="Nothing recurring yet" action={addRecurring}>
            Track the domains, hosting and tools you renew, and subscription income from your own projects. Client retainers are added from a client&apos;s Money tab.
          </EmptyState>
        ) : (
          <div className="space-y-10">
            <div className="flex justify-end">{addRecurring}</div>
            {[
              { title: "Money in", description: "Client retainers and your projects' subscriptions.", rows: incoming },
              { title: "Money out", description: "Domains, hosting and tools you renew.", rows: outgoing },
            ].map(
              (g) =>
                g.rows.length > 0 && (
                  <Section key={g.title} title={g.title} description={g.description}>
                    <div className="sheet px-4">
                      <RecurringList
                        rows={g.rows.map((r) => r.retainer)}
                        rates={rates}
                        today={today}
                        context={(r) =>
                          r.dealId || r.projectId ? (
                            <Link href={recurringHref(r)} className="hover:text-primary">{recurringContext.get(r.id) ?? "Open"}</Link>
                          ) : (
                            "Not linked to a project"
                          )
                        }
                        pay={(r) => (
                          <ModalButton
                            className="btn btn-ghost btn-sm"
                            trigger={<><CreditCard size={13} aria-hidden /> {r.direction === "cost" ? "Mark paid" : "Record payment"}</>}
                            title={`${r.direction === "cost" ? "Pay" : "Payment for"} ${r.label}`}
                          >
                            {r.dealId ? (
                              <PaymentForm dealId={r.dealId} currency={r.currency} today={today} retainerId={r.id} suggested={r.amount} idPrefix={`ret-${r.id}`} />
                            ) : (
                              <MarkPaidForm id={r.id} amount={r.amount} currency={r.currency} direction={r.direction} today={today} />
                            )}
                          </ModalButton>
                        )}
                      />
                    </div>
                  </Section>
                ),
            )}
          </div>
        ))}
    </>
  );
}

/** A period figure with its change against the previous period, in words and arrows. */
/** A period figure, with how it moved against the period before. */
function kpi({
  label,
  value,
  change,
  months,
  lowerIsBetter = false,
  points = false,
  negative = false,
}: {
  label: string;
  value: string;
  change: { now: number; before: number };
  months: number;
  lowerIsBetter?: boolean;
  points?: boolean;
  negative?: boolean;
}): FigureData {
  const diff = change.now - change.before;
  let text: string | null = null;
  if (points) text = change.before || change.now ? `${Math.abs(Math.round(diff))} pts` : null;
  else if (change.before) text = `${Math.abs(Math.round((diff / Math.abs(change.before)) * 100))}%`;
  const up = diff >= 0;
  const good = Math.round(diff) === 0 ? null : lowerIsBetter ? !up : up;
  return {
    label,
    value,
    tone: negative ? "late" : undefined,
    sub:
      text === null ? (
        <span className="text-faint">{change.now ? "Nothing to compare yet" : "No data yet"}</span>
      ) : (
        <>
          <span className={`font-medium ${good === null ? "text-muted" : good ? "text-good" : "text-late"}`}>
            <span aria-hidden>{good === null ? "=" : up ? "▲" : "▼"}</span> {good === null ? "Same" : `${up ? "Up" : "Down"} ${text}`}
          </span>{" "}
          <span className="text-muted">vs previous {countLabel(months, "month")}</span>
        </>
      ),
  };
}

/** A blank invoice for any deal, without going to the deal first. */
function NewInvoice({ deals }: { deals: { id: string; title: string }[] }) {
  return (
    <form action={createInvoice} className="mb-5 flex flex-wrap items-end gap-2">
      <div className="min-w-0 flex-1 sm:max-w-sm">
        <label htmlFor="ni-deal" className="label">New invoice for</label>
        <select id="ni-deal" name="dealId" required defaultValue="" className="input">
          <option value="" disabled>Pick a lead or project…</option>
          {deals.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
        </select>
      </div>
      <button className="btn">Create invoice</button>
      <p className="hint w-full">It starts from the lead&apos;s quote. To bill parts of the payment plan, use the project&apos;s Money tab.</p>
    </form>
  );
}
