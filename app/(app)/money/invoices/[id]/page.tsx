import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CreditCard, Printer, Trash2, WalletCards } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { dealCredit, getInvoice } from "@/lib/data-money";
import { getProject } from "@/lib/data-projects";
import { getClient } from "@/lib/data-clients";
import { formatDay, todayISO } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { applyCredit, deleteInvoice, deletePayment, restorePayment, setInvoiceStatus } from "@/app/actions/money";
import { setProjectStatus } from "@/app/actions/projects";
import { PROJECT_STATUS_LABEL, type ProjectStatus } from "@/lib/projects";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { UndoDelete } from "@/components/ui/undo-delete";
import { InvoiceEditor } from "@/components/invoice-editor";
import { InvoiceBadge } from "@/components/invoice-badge";
import { PaymentForm } from "@/components/money-forms";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/section";
import { ModalButton } from "@/components/ui/modal";
import { DetailSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Invoice" };

export default function InvoicePage({ params }: PageProps<"/money/invoices/[id]">) {
  return (
    <Page>
      <Suspense fallback={<DetailSkeleton />}>
        <InvoiceView params={params} />
      </Suspense>
    </Page>
  );
}

async function InvoiceView({ params }: Pick<PageProps<"/money/invoices/[id]">, "params">) {
  const { scope } = await requireWorkspace();
  const { id } = await params;
  const today = todayISO();
  const found = await getInvoice(scope, id, today);
  if (!found) notFound();
  const { invoice, deal, payments, paid, previous, state } = found;
  const [project, client, credit] = await Promise.all([
    deal.projectId ? getProject(scope, deal.projectId) : undefined,
    deal.clientId ? getClient(scope, deal.clientId) : undefined,
    state === "void" ? 0 : dealCredit(scope, deal.id, invoice.currency),
  ]);
  const balance = Math.max(invoice.total - paid, 0);
  const locked = state === "void" || paid > 0;

  async function markSent() {
    "use server";
    await setInvoiceStatus(invoice.id, "sent");
  }
  async function markDraft() {
    "use server";
    await setInvoiceStatus(invoice.id, "draft");
  }
  async function markVoid() {
    "use server";
    await setInvoiceStatus(invoice.id, "void");
  }
  async function takeCredit() {
    "use server";
    await applyCredit(invoice.id);
  }
  async function markDelivered() {
    "use server";
    if (project) await setProjectStatus(project.id, "done");
  }
  // The last invoice paid while the project is still being built: the natural next step.
  const offerDelivered = state === "paid" && invoice.kind !== "deposit" && !!project && ["planning", "in_progress", "on_hold"].includes(project.status);

  return (
    <>
      <PageHeader
        variant="detail"
        eyebrow={
          <>
            Invoice
            {client && (
              <>
                {" · For "}
                <Link href={`/clients/${client.id}`} className="text-primary hover:underline">{client.name}</Link>
              </>
            )}
            {" · "}
            <Link href={project ? `/projects/${project.id}?tab=money` : `/leads/${deal.id}?tab=money`} className="text-primary hover:underline">
              {project?.name ?? deal.title}
            </Link>
          </>
        }
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            <span className="num">{invoice.number}</span>
            <InvoiceBadge state={state} />
          </span>
        }
        action={
          <>
            {invoice.status === "draft" && (
              <form action={markSent}><button className="btn">Mark as sent</button></form>
            )}
            {invoice.status === "sent" && paid === 0 && (
              <form action={markDraft}><button className="btn btn-ghost">Back to draft</button></form>
            )}
            <Link href={`/print/invoices/${invoice.id}`} target="_blank" className="btn btn-primary max-sm:hidden">
              <Printer size={15} aria-hidden /> Open as PDF
            </Link>
            {/* Phones stay in the app: a new tab would leave it for the browser. */}
            <Link href={`/print/invoices/${invoice.id}`} className="btn btn-primary sm:hidden">
              <Printer size={15} aria-hidden /> PDF
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="sheet p-4 sm:p-5 md:p-6">
          {locked && state !== "void" && (
            <p className="mb-5 rounded-xl bg-tint px-4 py-3 text-[13px] text-muted">
              This invoice has payments, so its lines are locked. Void it and create a new one if something is wrong.
            </p>
          )}
          <InvoiceEditor invoice={invoice} locked={locked} previous={previous} />
        </section>

        {/* Phones: what's owed and Record payment come before the long form. */}
        <aside className="space-y-4 max-lg:order-first">
          <section className="sheet p-4">
            <dl className="space-y-1">
              <div className="flex justify-between"><dt className="text-muted">Total</dt><dd className="num font-medium">{formatMoney(invoice.total, invoice.currency)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Paid</dt><dd className="num">{formatMoney(paid, invoice.currency)}</dd></div>
              <div className="flex justify-between border-t border-line pt-1 font-semibold"><dt>Balance</dt><dd className="num">{formatMoney(balance, invoice.currency)}</dd></div>
            </dl>
          </section>

          {offerDelivered && (
            <section className="sheet p-4">
              <h2 className="heading mb-1">Paid in full</h2>
              <p className="mb-3 text-[13px] text-muted">
                {project?.name} is still {PROJECT_STATUS_LABEL[project?.status as ProjectStatus]?.toLowerCase()}. Is the work delivered?
              </p>
              <form action={markDelivered}>
                <button className="btn btn-primary btn-sm">Mark the project delivered</button>
              </form>
            </section>
          )}

          {state !== "void" && balance > 0 && credit > 0 && (
            <section className="sheet p-4">
              <p className="mb-3 text-[13px] text-muted">
                <span className="num font-semibold text-ink">{formatMoney(credit, invoice.currency)}</span> already received for this project isn&apos;t on any invoice, for example from a voided one.
              </p>
              <form action={takeCredit}>
                <button className="btn btn-primary w-full justify-center">
                  <WalletCards size={15} aria-hidden /> Apply {formatMoney(Math.min(credit, balance), invoice.currency)} credit
                </button>
              </form>
            </section>
          )}

          {state !== "void" && balance > 0 && (
            <ModalButton
              className={`btn w-full justify-center ${credit > 0 ? "" : "btn-primary"}`}
              trigger={<><CreditCard size={15} aria-hidden /> Record payment</>}
              title="Record a payment"
              description={`${formatMoney(balance, invoice.currency)} still to pay on ${invoice.number}.`}
            >
              <PaymentForm dealId={deal.id} currency={invoice.currency} today={today} invoiceId={invoice.id} suggested={balance} />
            </ModalButton>
          )}

          {payments.length > 0 && (
            <section className="sheet p-4">
              <h2 className="heading mb-2">Payments</h2>
              <ul>
                {payments.map((p) => (
                  <li key={p.id} className="group flex min-h-11 items-center justify-between gap-2 border-b border-line py-1 text-[13px] last:border-b-0">
                    <span>
                      <span className="num font-medium">{formatMoney(p.amount, p.currency)}</span>{" "}
                      <span className="text-muted">{formatDay(p.paidOn)}{p.method ? `, ${p.method}` : ""}</span>
                    </span>
                    <UndoDelete label={`Delete payment of ${formatMoney(p.amount, p.currency)}`} what="Payment" remove={deletePayment.bind(null, p.id)} restore={restorePayment} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {state !== "void" && (
            <div className="flex flex-wrap gap-2">
              <ConfirmDialog
                trigger="Void invoice"
                triggerClassName="btn btn-ghost btn-sm hover:!text-late"
                title={`Void ${invoice.number}?`}
                confirmLabel="Void invoice"
                action={markVoid}
              >
                The number stays in your records, marked void, and its milestones can be invoiced again.
                {paid > 0 && (
                  <>
                    {" "}The <span className="num font-medium text-ink">{formatMoney(paid, invoice.currency)}</span> already paid on it stays in Received as credit, and you can apply it to the next invoice.
                  </>
                )}
              </ConfirmDialog>
              {invoice.status === "draft" && payments.length === 0 && (
                <ConfirmDialog
                  trigger={<><Trash2 size={14} aria-hidden /> Delete draft</>}
                  triggerClassName="btn btn-ghost btn-sm hover:!text-late"
                  title={`Delete draft ${invoice.number}?`}
                  confirmLabel="Delete draft"
                  action={deleteInvoice}
                  fields={{ id: invoice.id }}
                >
                  The draft is removed. Its milestones can be invoiced again.
                </ConfirmDialog>
              )}
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
