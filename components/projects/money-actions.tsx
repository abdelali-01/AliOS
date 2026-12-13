"use client";

import { useState, useTransition, type ReactNode } from "react";
import { ChevronDown, CreditCard, FilePlus2, MoreHorizontal, Plus, Receipt, Repeat, SlidersHorizontal } from "lucide-react";
import { createInvoice } from "@/app/actions/money";
import { Menu, MenuItem, MenuSeparator } from "../ui/menu";
import { CloseModalContext, Modal } from "../ui/modal";

type FormKey = "payment" | "expense" | "milestone" | "plan" | "retainer" | "recurring" | "income";

const TITLES: Record<FormKey, { title: string; description?: string }> = {
  payment: { title: "Record a payment", description: "For money that didn't come through an invoice. To pay an invoice, record it from the invoice so its balance updates." },
  expense: { title: "Add an expense", description: "Hosting, domains, tools, ads: what this project costs you." },
  milestone: { title: "Add to the payment plan", description: "A part of the price to bill, like a deposit or the final payment." },
  plan: { title: "Plan the payments", description: "Split the price into parts, by percentage or by amount. Parts already invoiced stay as they are." },
  retainer: { title: "Add a retainer", description: "Monthly or yearly maintenance and hosting, billed while it runs." },
  recurring: { title: "Add a recurring item", description: "A domain, hosting or tool you renew, or subscription income. It reminds you when it's due." },
  income: { title: "Record other income", description: "Sales or subscriptions that didn't go through an invoice." },
};

/**
 * Everything you can add to a project's money, in one bar. Each form opens in
 * a modal and closes once saved. Billing actions only show for client work.
 */
export function MoneyActions({
  dealId,
  forms,
}: {
  /** The lead the project was won from; billing needs it. */
  dealId?: string;
  forms: Partial<Record<FormKey, ReactNode>>;
}) {
  const [open, setOpen] = useState<FormKey | null>(null);
  const [pending, start] = useTransition();
  const run = (action: (fd: FormData) => Promise<void>, fields: Record<string, string>) =>
    start(async () => {
      const fd = new FormData();
      for (const [k, v] of Object.entries(fields)) fd.set(k, v);
      await action(fd);
    });

  return (
    <div className="flex flex-wrap items-center gap-2" aria-busy={pending}>
      {dealId ? (
        <>
          <Menu
            label="New invoice"
            showTitle={false}
            align="start"
            width="w-60"
            triggerClassName="btn btn-primary"
            trigger={
              <>
                <FilePlus2 size={15} aria-hidden /> New invoice <ChevronDown size={14} aria-hidden />
              </>
            }
          >
            <MenuItem onSelect={() => document.getElementById("plan")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
              <Receipt size={15} aria-hidden /> From the payment plan
            </MenuItem>
            <MenuItem onSelect={() => run(createInvoice, { dealId })}>
              <Plus size={15} aria-hidden /> Blank invoice
            </MenuItem>
          </Menu>
          <button type="button" className="btn" onClick={() => setOpen("payment")}>
            <CreditCard size={15} aria-hidden /> Record payment
          </button>
        </>
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => setOpen("income")}>
          <Plus size={15} aria-hidden /> Record income
        </button>
      )}
      <button type="button" className="btn" onClick={() => setOpen("expense")}>
        <Plus size={15} aria-hidden /> Expense
      </button>
      {!dealId && forms.recurring && (
        <button type="button" className="btn" onClick={() => setOpen("recurring")}>
          <Repeat size={15} aria-hidden /> Recurring
        </button>
      )}
      {dealId && (
        <Menu label="More money actions" align="start" width="w-60" triggerClassName="btn" trigger={<><MoreHorizontal size={16} aria-hidden /> More</>}>
          {forms.plan && (
            <MenuItem onSelect={() => setOpen("plan")}>
              <SlidersHorizontal size={15} aria-hidden /> Plan the payments…
            </MenuItem>
          )}
          {forms.milestone && <MenuItem onSelect={() => setOpen("milestone")}>Add to the payment plan</MenuItem>}
          {(forms.retainer || forms.recurring || forms.income) && <MenuSeparator />}
          {forms.retainer && <MenuItem onSelect={() => setOpen("retainer")}>Add a retainer</MenuItem>}
          {forms.recurring && <MenuItem onSelect={() => setOpen("recurring")}>Add your own recurring cost</MenuItem>}
          {forms.income && <MenuItem onSelect={() => setOpen("income")}>Record other income</MenuItem>}
        </Menu>
      )}

      <Modal
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open ? TITLES[open].title : ""}
        description={open ? TITLES[open].description : undefined}
        size={open === "income" || open === "plan" || open === "recurring" ? "lg" : "md"}
      >
        <CloseModalContext value={() => setOpen(null)}>{open ? forms[open] : null}</CloseModalContext>
      </Modal>
    </div>
  );
}
