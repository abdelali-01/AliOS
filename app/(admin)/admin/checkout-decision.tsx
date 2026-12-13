import type { BillingCheckout } from "@/lib/db/schema";
import { approveCheckoutAction, rejectCheckoutAction } from "@/app/actions/checkout";
import { formatMoney } from "@/lib/format";
import { AdminActionButton } from "./action-button";
import { t } from "@/lib/i18n";

// A payment waiting on an admin (P5.4): its receipt, Approve, Reject. Shared by
// Money › Payments and the overview's To do list, so both decide the same way.
export function CheckoutDecision({ c, who }: { c: Pick<BillingCheckout, "id" | "ref" | "amount" | "status" | "receiptKey">; who: string }) {
  return (
    <span className="flex flex-wrap justify-end gap-2">
      {c.receiptKey && (
        <a href={`/admin/payments/${c.id}/receipt`} target="_blank" rel="noopener noreferrer" className="btn btn-sm">
          {t("checkout.admin.receipt")}
        </a>
      )}
      {c.status === "submitted" && (
        <>
          <AdminActionButton
            label={t("checkout.admin.approve")}
            title={t("checkout.admin.approveTitle", { ref: c.ref })}
            description={t("checkout.admin.approveHint", { amount: formatMoney(c.amount, "DZD"), who })}
            action={approveCheckoutAction}
            fields={{ checkoutId: c.id }}
            submit={t("checkout.admin.approve")}
            successText={t("checkout.admin.approved")}
          />
          <AdminActionButton label={t("checkout.admin.reject")} title={t("checkout.admin.rejectTitle", { ref: c.ref })} action={rejectCheckoutAction} fields={{ checkoutId: c.id }} submit={t("checkout.admin.reject")} successText={t("checkout.admin.rejected")} danger>
            <div className="space-y-1.5">
              <label className="label" htmlFor={`said-${c.id}`}>
                {t("checkout.admin.said")}
              </label>
              <textarea id={`said-${c.id}`} name="said" required minLength={3} maxLength={300} rows={2} className="input" placeholder={t("checkout.admin.saidPlaceholder")} />
              <p className="text-[12.5px] text-muted">{t("checkout.admin.saidHint")}</p>
            </div>
          </AdminActionButton>
        </>
      )}
    </span>
  );
}
