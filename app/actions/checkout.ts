"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { requirePlatformAdmin, requireWorkspace } from "@/lib/auth";
import { asFormState } from "@/lib/ops/errors";
import { billingMode } from "@/lib/billing";
import { approveCheckout, cancelCheckout, manualDetailsOf, manualPaymentSettings, manualReady, quoteCheckout, rejectCheckout, setManualPaymentSettings, startCheckout, submitReceipt, type ManualDetails, type Receipt } from "@/lib/checkout";
import { checkSlickpay, isSlickpayAvailable, slickpayConfig } from "@/lib/slickpay";
import { consumeAttempt } from "@/lib/throttle";
import { formatMoney } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { FormState } from "./auth";

// Paying for a plan (P5.4): the checkout sheet on Settings → Plan and billing,
// and the admin console's payments queue. Each action re-checks the session.

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

export type CheckoutQuote =
  | { error: string }
  | {
      amount: number;
      amountText: string;
      /** The waiting promo code taken off this payment, as text; null when none. */
      promoText: { code: string; amount: string } | null;
      card: boolean;
      manual: boolean;
      /** The payer's name, to fill the card form. */
      name: string;
    };

/** What the sheet shows before paying: the amount (worked out here) and the ways to pay that are open. */
export async function checkoutQuoteAction(input: { plan: string; period: string; seats?: number }): Promise<CheckoutQuote> {
  const { scope, user } = await requireWorkspace();
  if (billingMode() !== "live") return { error: t("billing.paySoon") };
  const res = await asFormState(() => quoteCheckout(scope, input));
  if ("error" in res) return { error: res.error ?? t("checkout.errors.generic") };
  const manual = manualReady(await manualPaymentSettings());
  return { amount: res.value.amount, amountText: formatMoney(res.value.amount, "DZD"), promoText: res.value.promo ? { code: res.value.promo.code, amount: formatMoney(res.value.promo.off, "DZD") } : null, card: isSlickpayAvailable(), manual, name: user.name };
}

/** Pays by card: creates the SlickPay invoice and sends the person to SATIM's page. */
export async function payByCardAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope, user } = await requireWorkspace();
  const res = await asFormState(() =>
    startCheckout(scope, { id: user.id, name: user.name, email: user.email }, { plan: str(formData, "plan"), period: str(formData, "period"), seats: str(formData, "seats") || undefined, method: "slickpay" }),
  );
  if ("error" in res) return { error: res.error };
  redirect(res.value.payUrl!);
}

export type ManualStart = { error: string } | ManualDetails;

/** Starts a manual payment: a reference to put on the transfer, and the receipt to upload next. */
export async function startManualAction(input: { plan: string; period: string; seats?: number }): Promise<ManualStart> {
  const { scope, user } = await requireWorkspace();
  const res = await asFormState(() => startCheckout(scope, { id: user.id, name: user.name, email: user.email }, { ...input, method: "manual" }));
  if ("error" in res) return { error: res.error ?? t("checkout.errors.generic") };
  return manualDetailsOf(res.value.checkout);
}

/** Sends a manual payment for checking: the payer's name and phone, and the receipt. */
export async function submitReceiptAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireWorkspace();
  if (!(await consumeAttempt(`receipt:${user.id}`, 5))) return { error: t("checkout.errors.tooMany") };
  const file = formData.get("receipt");
  const receipt: Receipt | null = file instanceof File && file.size > 0 ? { type: file.type, body: new Uint8Array(await file.arrayBuffer()) } : null;
  const res = await asFormState(() => submitReceipt(user.id, str(formData, "ref"), receipt, { name: str(formData, "name"), phone: str(formData, "phone") }));
  if ("error" in res) return { error: res.error };
  refresh();
  return { ok: true };
}

/** Gives up an unfinished payment. */
export async function cancelCheckoutAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireWorkspace();
  const res = await asFormState(() => cancelCheckout(user.id, str(formData, "ref")));
  if ("error" in res) return { error: res.error };
  refresh();
  return { ok: true };
}

// ——— Admin console ———

async function adminDone<T>(run: () => Promise<T>): Promise<FormState> {
  const res = await asFormState(run);
  if ("error" in res) return { error: res.error };
  refresh();
  return { ok: true };
}

/** Approves a manual payment, with a reason for the log. */
export async function approveCheckoutAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return adminDone(() => approveCheckout({ id: user.id, email: user.email }, str(formData, "checkoutId"), str(formData, "reason")));
}

/** Rejects a receipt: what the payer reads, and a reason for the log. */
export async function rejectCheckoutAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return adminDone(() => rejectCheckout({ id: user.id, email: user.email }, str(formData, "checkoutId"), str(formData, "said"), str(formData, "reason")));
}

/** Sets the account manual payments go to and the WhatsApp number. */
export async function setManualPaymentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return adminDone(() =>
    setManualPaymentSettings({ id: user.id, email: user.email }, { ccp: str(formData, "ccp"), ccpKey: str(formData, "ccpKey"), rip: str(formData, "rip"), holder: str(formData, "holder"), whatsapp: str(formData, "whatsapp") }),
  );
}


/** Read-only calls to SlickPay with the configured key: OK, or why it's refused. Changes nothing, so no log entry. */
export async function testSlickpayAction(): Promise<FormState> {
  await requirePlatformAdmin();
  const cfg = slickpayConfig();
  if (!cfg) return { error: t("checkout.admin.slickpay.noKey") };
  const res = await checkSlickpay(cfg);
  if (res.ok) return { ok: true, notice: t("checkout.admin.slickpay.ok") };
  if (res.reason === "badKey") return { error: t("checkout.admin.slickpay.badKey") };
  if (res.reason === "noAccount") return { error: t("checkout.admin.slickpay.noAccount") };
  return { error: t("checkout.admin.slickpay.failed", { message: res.message }) };
}
