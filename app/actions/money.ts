"use server";

import type { TenantScope } from "@/lib/scope";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { and, asc, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { templateOnStatusChange } from "@/lib/invoice-templates";
import { getDeal } from "@/lib/data";
import { getProject } from "@/lib/data-projects";
import { linkContext } from "@/lib/links";
import { emitDealEvent, emitProjectEvent, sweepProject } from "@/lib/rules/run";
import { describeEffects, type RuleEffect } from "@/lib/rules/engine";
import { getSettings } from "@/lib/data-docs";
import { getInvoice, nextInvoiceNumber } from "@/lib/data-money";
import { logActivity } from "@/lib/activity";
import { logProjectActivity } from "@/lib/project-process";
import { addDays, todayISO } from "@/lib/dates";
import { formatMoney, parseAmount } from "@/lib/format";
import { canConvert, convert, EXPENSE_CATEGORIES, lineTotal } from "@/lib/money";
import { INVOICE_KINDS, inferKind } from "@/lib/invoice-totals";
import { CURRENCIES } from "@/lib/stages";
import { leadHref } from "@/lib/routes";
import type { Deal, Expense, InvoiceLine, Milestone, Payment, Retainer } from "@/lib/db/schema";
import type { FormState } from "./auth";

const { milestones, invoices, payments, retainers, expenses, projectRevenue } = schema;

const amount = z
  .string()
  .transform((v, ctx) => {
    const n = parseAmount(v);
    if (n === null || Number.isNaN(n) || n <= 0) {
      ctx.addIssue({ code: "custom", message: "Enter an amount greater than zero." });
      return z.NEVER;
    }
    return n;
  });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
const optionalDay = z
  .string()
  .optional()
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a valid date.")
  .transform((v) => (v ? v : null));
const text = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null));

const firstError = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";

async function ownedDeal(id: unknown) {
  const { user, scope } = await requireWorkspace();
  const deal = await getDeal(scope, String(id ?? ""));
  if (!deal) throw new Error("Lead not found");
  return { user, scope, deal };
}

// ---------- milestones ----------

const milestoneFields = z.object({
  label: z.string().trim().min(1, "Name the milestone, like “Deposit”."),
  amount,
  dueDate: optionalDay,
});

export async function saveMilestone(_prev: FormState, formData: FormData): Promise<FormState> {
  const { deal, scope } = await ownedDeal(formData.get("dealId"));
  const parsed = milestoneFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };

  const d = await db(scope);
  const id = String(formData.get("id") ?? "");
  if (id) {
    await d
      .update(milestones)
      .set(parsed.data)
      .where(and(and(eq(milestones.id, id), eq(milestones.dealId, deal.id)), eq(milestones.workspaceId, scope.workspaceId)));
  } else {
    const existing = await d.select({ id: milestones.id }).from(milestones).where(and(eq(milestones.dealId, deal.id), eq(milestones.workspaceId, scope.workspaceId)));
    await d.insert(milestones).values({ workspaceId: scope.workspaceId, ...parsed.data, dealId: deal.id, position: existing.length });
  }
  refresh();
  return { ok: true };
}

export async function deleteMilestone(dealId: string, id: string) {
  const { deal, scope } = await ownedDeal(dealId);
  const d = await db(scope);
  const [removed] = await d
    .delete(milestones)
    .where(and(and(eq(milestones.id, id), eq(milestones.dealId, deal.id), isNull(milestones.invoiceId)), eq(milestones.workspaceId, scope.workspaceId)))
    .returning();
  refresh();
  return removed ?? null;
}

export async function restoreMilestone(snapshot: Milestone) {
  const { scope } = await requireWorkspace();
  const { deal } = await ownedDeal(snapshot.dealId);
  const d = await db(scope);
  await d.insert(milestones).values({ ...snapshot, dealId: deal.id, invoiceId: null }).onConflictDoNothing();
  refresh();
}

const FINAL_LABEL = { fr: "Solde à la livraison", en: "Final payment on delivery" };

/** What the payment plan should add up to, in the deal's currency: the project's price once won, else the quote. */
async function planTarget(scope: TenantScope, deal: Deal) {
  const project = deal.projectId ? await getProject(scope, deal.projectId) : undefined;
  if (project?.price != null) {
    const { rates } = await getSettings(scope);
    // With no rate saved, the price is unknown in this currency, not zero.
    if (canConvert(project.currency, deal.currency, rates)) return convert(project.price, project.currency, deal.currency, rates);
  }
  return deal.budgetMax ?? deal.budgetMin ?? null;
}

/** Adds what the plan is missing of the price as one final part. */
export async function addPlanRemainder(dealId: string) {
  const { deal, scope } = await ownedDeal(dealId);
  const target = await planTarget(scope, deal);
  if (!target) return;
  const d = await db(scope);
  const all = await d.select({ amount: milestones.amount, position: milestones.position }).from(milestones).where(and(eq(milestones.dealId, deal.id), eq(milestones.workspaceId, scope.workspaceId)));
  const gap = cents(target - all.reduce((s, m) => s + m.amount, 0));
  if (gap <= 0) return;
  await d.insert(milestones).values({
    workspaceId: scope.workspaceId,
    dealId: deal.id,
    label: FINAL_LABEL[deal.language === "en" ? "en" : "fr"],
    amount: gap,
    position: all.reduce((p, m) => Math.max(p, m.position + 1), 0),
    dueDate: deal.deadline,
  });
  refresh();
}

const planRows = z
  .array(
    z.object({
      label: z.string().trim().min(1, "Name every part, like “Deposit”."),
      amount: z.number().positive("Every part needs an amount above zero."),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.").nullable(),
    }),
  )
  .min(1, "Add at least one part.")
  .max(20);

/** Replaces the not-yet-invoiced parts of the plan; billed parts stay as they are. */
export async function savePlan(dealId: string, rows: unknown): Promise<FormState> {
  const { deal, scope } = await ownedDeal(dealId);
  const parsed = planRows.safeParse(rows);
  if (!parsed.success) return { error: firstError(parsed.error) };
  const d = await db(scope);
  await d.transaction(async (tx) => {
    const billed = await tx
      .select({ position: milestones.position })
      .from(milestones)
      .where(and(and(eq(milestones.dealId, deal.id), isNotNull(milestones.invoiceId)), eq(milestones.workspaceId, scope.workspaceId)));
    const start = billed.reduce((p, m) => Math.max(p, m.position + 1), 0);
    await tx.delete(milestones).where(and(and(eq(milestones.dealId, deal.id), isNull(milestones.invoiceId)), eq(milestones.workspaceId, scope.workspaceId)));
    await tx.insert(milestones).values(parsed.data.map((r, i) => ({ workspaceId: scope.workspaceId, ...r, amount: cents(r.amount), dealId: deal.id, position: start + i })));
  });
  refresh();
  return { ok: true };
}

const cents = (n: number) => Math.round(n * 100) / 100;

// ---------- invoices ----------

export async function createInvoice(formData: FormData) {
  const { deal, scope } = await ownedDeal(formData.get("dealId"));
  const ids = formData.getAll("milestoneId").map(String);
  const d = await db(scope);
  const all = await d.select().from(milestones).where(and(eq(milestones.dealId, deal.id), eq(milestones.workspaceId, scope.workspaceId)));
  const picked = all.filter((m) => ids.includes(m.id) && !m.invoiceId);
  const { kind, projectTotal } = inferKind(picked.map((m) => m.id), all);

  const fr = deal.language === "fr";
  const lines: InvoiceLine[] = picked.length
    ? picked.map((m) => ({ description: `${deal.title}: ${m.label}`, quantity: 1, unitPrice: m.amount }))
    : [{ description: deal.title, quantity: 1, unitPrice: deal.budgetMax ?? deal.budgetMin ?? 0 }];

  const profile = await getSettings(scope);
  const today = todayISO();
  const number = await nextInvoiceNumber(scope, profile.invoicePrefix, today.slice(0, 4));

  const id = await d.transaction(async (tx) => {
    const [inv] = await tx
      .insert(invoices)
      .values({
        workspaceId: scope.workspaceId, ownerId: scope.userId,
        dealId: deal.id,
        number,
        issueDate: today,
        dueDate: addDays(today, 14),
        currency: deal.currency,
        language: fr ? "fr" : "en",
        lines,
        total: lineTotal(lines),
        kind,
        projectTotal,
      })
      .returning({ id: invoices.id });
    if (picked.length) {
      await tx.update(milestones).set({ invoiceId: inv.id }).where(and(and(inArray(milestones.id, picked.map((m) => m.id)), isNull(milestones.invoiceId)), eq(milestones.workspaceId, scope.workspaceId)));
    }
    return inv.id;
  });
  await logActivity(deal.id, "invoice", `Invoice ${number} drafted`, scope.userId);
  redirect(`/money/invoices/${id}`);
}

const invoiceFields = z.object({
  issueDate: day,
  dueDate: optionalDay,
  language: z.enum(["fr", "en"]),
  currency: z.enum(CURRENCIES),
  notes: text,
  kind: z.enum(INVOICE_KINDS),
  projectTotal: z
    .string()
    .optional()
    .transform((v, ctx) => {
      const n = parseAmount(v);
      if (n === null) return null;
      if (Number.isNaN(n) || n <= 0) {
        ctx.addIssue({ code: "custom", message: "The project total must be an amount greater than zero." });
        return z.NEVER;
      }
      return n;
    }),
});

const lineSchema = z
  .array(
    z.object({
      description: z.string().trim().min(1, "Every line needs a description."),
      quantity: z.number().positive("Quantity must be more than zero."),
      unitPrice: z.number().min(0, "Prices can't be negative."),
    }),
  )
  .min(1, "Add at least one line.")
  .max(100);

export async function saveInvoice(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const found = await getInvoice(scope, String(formData.get("id") ?? ""), todayISO());
  if (!found) return { error: "Invoice not found." };
  if (found.invoice.status === "void") return { error: "This invoice is void. Create a new one instead." };

  const parsed = invoiceFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };
  let rawLines: unknown;
  try {
    rawLines = JSON.parse(String(formData.get("lines") ?? "[]"));
  } catch {
    return { error: "The invoice lines couldn't be read." };
  }
  const lines = lineSchema.safeParse(rawLines);
  if (!lines.success) return { error: firstError(lines.error) };

  const total = lineTotal(lines.data);
  const { kind } = parsed.data;
  // A standard invoice has no project total; a deposit can't exceed its project.
  const projectTotal = kind === "standard" ? null : parsed.data.projectTotal;
  if (kind === "deposit" && projectTotal !== null && total > projectTotal) {
    return { error: "A deposit can't be more than the project total." };
  }

  const d = await db(scope);
  await d
    .update(invoices)
    .set({ ...parsed.data, projectTotal, lines: lines.data, total })
    .where(and(eq(invoices.id, found.invoice.id), eq(invoices.workspaceId, scope.workspaceId)));
  refresh();
  return { ok: true };
}

export async function setInvoiceStatus(id: string, status: "draft" | "sent" | "void") {
  const { scope } = await requireWorkspace();
  const found = await getInvoice(scope, id, todayISO());
  if (!found || !["draft", "sent", "void"].includes(status)) return;
  const d = await db(scope);
  // Leaving draft freezes the invoice template on it (P4.2); back to draft, it follows the template again.
  const template = await templateOnStatusChange(scope, found.invoice, status);
  await d
    .update(invoices)
    .set({ status, sentAt: status === "sent" ? new Date() : found.invoice.sentAt, ...(template !== undefined ? { template } : {}) })
    .where(and(eq(invoices.id, id), eq(invoices.workspaceId, scope.workspaceId)));
  if (status === "void") {
    // Its milestones can be invoiced again, and money already received becomes credit for the next invoice.
    await d.update(milestones).set({ invoiceId: null }).where(and(eq(milestones.invoiceId, id), eq(milestones.workspaceId, scope.workspaceId)));
    await d.update(payments).set({ invoiceId: null }).where(and(eq(payments.invoiceId, id), eq(payments.workspaceId, scope.workspaceId)));
  }
  const credit = status === "void" && found.paid > 0 ? `, ${formatMoney(found.paid, found.invoice.currency)} kept as credit` : "";
  await logActivity(
    found.deal.id,
    "invoice",
    `Invoice ${found.invoice.number} ${status === "sent" ? "sent" : status === "void" ? "voided" : "back to draft"}${credit}`, scope.userId);
  if (status === "sent" && found.invoice.status !== "sent") {
    await emitDealEvent(scope, found.deal.id, { type: "invoice.sent", key: `invoice-sent:${id}` });
  }
  refresh();
}

export async function deleteInvoice(formData: FormData) {
  const { scope } = await requireWorkspace();
  const found = await getInvoice(scope, String(formData.get("id") ?? ""), todayISO());
  if (!found) return;
  if (found.invoice.status !== "draft" || found.payments.length) {
    throw new Error("Only unpaid drafts can be deleted. Void the invoice instead.");
  }
  const d = await db(scope);
  await d.delete(invoices).where(and(eq(invoices.id, found.invoice.id), eq(invoices.workspaceId, scope.workspaceId)));
  redirect(leadHref(found.deal, "money"));
}

// ---------- payments ----------

const paymentFields = z.object({
  amount,
  currency: z.enum(CURRENCIES),
  paidOn: day,
  method: text,
  note: text,
  invoiceId: z.string().optional().transform((v) => (v ? v : null)),
  retainerId: z.string().optional().transform((v) => (v ? v : null)),
});

export async function recordPayment(_prev: FormState, formData: FormData): Promise<FormState> {
  const { deal, scope } = await ownedDeal(formData.get("dealId"));
  const parsed = paymentFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };
  const data = parsed.data;
  const d = await db(scope);
  let sentNow = false;

  // Check everything first: nothing may change until the payment is sure to be recorded.
  const found = data.invoiceId ? await getInvoice(scope, data.invoiceId, todayISO()) : null;
  if (data.invoiceId) {
    if (!found || found.deal.id !== deal.id) return { error: "Invoice not found." };
    if (found.invoice.status === "void") return { error: "This invoice is void." };
    if (found.invoice.currency !== data.currency) {
      return { error: `This invoice is in ${found.invoice.currency}. Record the payment in the same currency.` };
    }
  }
  const [ret] = data.retainerId
    ? await d
        .select()
        .from(retainers)
        .where(and(eq(retainers.id, data.retainerId), eq(retainers.workspaceId, scope.workspaceId), eq(retainers.dealId, deal.id)))
    : [];
  if (data.retainerId && !ret) return { error: "Retainer not found." };

  // The same payment saved twice in a row (a double click, a retried request) is a mistake, not a second payment.
  const [twin] = await d
    .select({ id: payments.id })
    .from(payments)
    .where(and(
      and(
        eq(payments.dealId, deal.id),
        eq(payments.amount, data.amount),
        eq(payments.currency, data.currency),
        eq(payments.paidOn, data.paidOn),
        data.invoiceId ? eq(payments.invoiceId, data.invoiceId) : isNull(payments.invoiceId),
        gte(payments.createdAt, new Date(Date.now() - 2 * 60_000)),
      ),
      eq(payments.workspaceId, scope.workspaceId),
    ))
    .limit(1);
  if (twin) return { error: "This payment was just recorded. Check the payments list before adding it again." };

  if (found?.invoice.status === "draft") {
    const template = await templateOnStatusChange(scope, found.invoice, "sent");
    await d.update(invoices).set({ status: "sent", sentAt: new Date(), template }).where(and(eq(invoices.id, found.invoice.id), eq(invoices.workspaceId, scope.workspaceId)));
    sentNow = true;
  }
  if (ret) await advanceDue(ret);

  const [payment] = await d.insert(payments).values({ ...data, workspaceId: scope.workspaceId, ownerId: scope.userId, dealId: deal.id }).returning();
  await logActivity(deal.id, "payment", `Payment received: ${formatMoney(data.amount, data.currency)}`, scope.userId);

  // Project rules: a payment arrived, and maybe an invoice is now paid in full.
  const effects: RuleEffect[] = [];
  if (deal.projectId) {
    // Paid while still a draft: it was sent too, as far as the rules go.
    if (sentNow) effects.push(...(await emitDealEvent(scope, deal.id, { type: "invoice.sent", key: `invoice-sent:${data.invoiceId}` })));
    effects.push(...(await emitDealEvent(scope, deal.id, { type: "payment.recorded", key: `payment:${payment.id}` })));
    if (data.invoiceId) {
      const after = await getInvoice(scope, data.invoiceId, todayISO());
      if (after && after.invoice.status !== "void" && after.paid >= after.invoice.total) {
        effects.push(...(await emitDealEvent(scope, deal.id, { type: "invoice.paid", key: `invoice-paid:${data.invoiceId}` })));
      }
    }
  }
  refresh();
  return { ok: true, notice: describeEffects(effects) };
}

/**
 * Puts the deal's credit (payments on no invoice, e.g. from a voided one) toward
 * this invoice's balance, oldest first. A payment bigger than what's left is split.
 */
export async function applyCredit(invoiceId: string) {
  const { scope } = await requireWorkspace();
  const found = await getInvoice(scope, invoiceId, todayISO());
  if (!found || found.invoice.status === "void") return;
  const { invoice, deal } = found;
  let left = cents(invoice.total - found.paid);
  if (left <= 0) return;
  // Paying a draft sends it, which freezes its template (P4.2).
  const frozen = (await templateOnStatusChange(scope, invoice, "sent")) ?? null;

  const d = await db(scope);
  const credit = await d
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.workspaceId, scope.workspaceId),
        eq(payments.dealId, deal.id),
        isNull(payments.invoiceId),
        isNull(payments.retainerId),
        eq(payments.currency, invoice.currency),
      ),
    )
    .orderBy(asc(payments.paidOn), asc(payments.createdAt));
  if (!credit.length) return;

  await d.transaction(async (tx) => {
    for (const p of credit) {
      if (left <= 0) break;
      if (p.amount <= left) {
        await tx.update(payments).set({ invoiceId: invoice.id }).where(and(eq(payments.id, p.id), eq(payments.workspaceId, scope.workspaceId)));
        left = cents(left - p.amount);
      } else {
        await tx.update(payments).set({ invoiceId: invoice.id, amount: left }).where(and(eq(payments.id, p.id), eq(payments.workspaceId, scope.workspaceId)));
        await tx.insert(payments).values({
          workspaceId: scope.workspaceId,
          ownerId: p.ownerId,
          dealId: p.dealId,
          amount: cents(p.amount - left),
          currency: p.currency,
          paidOn: p.paidOn,
          method: p.method,
          note: p.note,
        });
        left = 0;
      }
    }
    if (invoice.status === "draft") await tx.update(invoices).set({ status: "sent", sentAt: new Date(), template: frozen }).where(and(eq(invoices.id, invoice.id), eq(invoices.workspaceId, scope.workspaceId)));
  });
  await logActivity(deal.id, "payment", `Credit applied to invoice ${invoice.number}`, scope.userId);

  if (deal.projectId) {
    if (invoice.status === "draft") await emitDealEvent(scope, deal.id, { type: "invoice.sent", key: `invoice-sent:${invoice.id}` });
    if (left <= 0) await emitDealEvent(scope, deal.id, { type: "invoice.paid", key: `invoice-paid:${invoice.id}` });
  }
  refresh();
}

export async function deletePayment(id: string) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  const [removed] = await d
    .delete(payments)
    .where(and(eq(payments.id, id), eq(payments.workspaceId, scope.workspaceId)))
    .returning();
  refresh();
  return removed ?? null;
}

export async function restorePayment(snapshot: Payment) {
  const { deal, scope } = await ownedDeal(snapshot.dealId);
  if (snapshot.invoiceId && !(await getInvoice(scope, snapshot.invoiceId, todayISO()))) return;
  const d = await db(scope);
  await d.insert(payments).values({ ...snapshot, workspaceId: scope.workspaceId, ownerId: scope.userId, dealId: deal.id }).onConflictDoNothing();
  refresh();
}

// ---------- retainers ----------

const retainerFields = z.object({
  label: z.string().trim().min(1, "Name it, like “Hosting and maintenance”."),
  amount,
  currency: z.enum(CURRENCIES),
  interval: z.enum(["monthly", "yearly"]),
  nextDueDate: day,
});

const recurringFields = retainerFields.extend({
  direction: z.enum(["income", "cost"]).default("cost"),
  projectId: z.string().optional().transform((v) => (v ? v : null)),
  category: z.enum(EXPENSE_CATEGORIES).optional().catch(undefined).transform((v) => v ?? null),
});

/** One period paid: the next due date moves a month or a year on. */
async function advanceDue(ret: Retainer) {
  const { scope } = await requireWorkspace();
  const next = new Date(`${ret.nextDueDate}T00:00:00Z`);
  if (ret.interval === "yearly") next.setUTCFullYear(next.getUTCFullYear() + 1);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  const d = await db(scope);
  await d
    .update(retainers)
    .set({ nextDueDate: next.toISOString().slice(0, 10) })
    .where(and(eq(retainers.id, ret.id), eq(retainers.workspaceId, ret.workspaceId)));
}

/**
 * A retainer billed to a client (with a dealId), or a recurring item of your
 * own: a product's subscription income, or a domain, hosting or tool you pay for.
 */
export async function saveRetainer(_prev: FormState, formData: FormData): Promise<FormState> {
  if (formData.get("dealId")) {
    const { deal, scope } = await ownedDeal(formData.get("dealId"));
    const parsed = retainerFields.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: firstError(parsed.error) };
    const d = await db(scope);
    await d.insert(retainers).values({ ...parsed.data, workspaceId: scope.workspaceId, ownerId: scope.userId, dealId: deal.id, direction: "income" });
    await logActivity(deal.id, "retainer", `Retainer added: ${parsed.data.label}`, scope.userId);
    refresh();
    return { ok: true };
  }

  const { scope } = await requireWorkspace();
  const parsed = recurringFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };
  const data = parsed.data;
  const project = data.projectId ? await getProject(scope, data.projectId) : undefined;
  if (data.projectId && !project) return { error: "That project no longer exists." };
  // Income lands in a project's revenue when it's paid, so it needs one.
  if (data.direction === "income" && !project) return { error: "Pick the project this income comes from." };
  const d = await db(scope);
  await d.insert(retainers).values({
    ...data,
    category: data.direction === "cost" ? data.category : null,
    workspaceId: scope.workspaceId, ownerId: scope.userId,
    dealId: null,
    projectId: project?.id ?? null,
  });
  if (project) {
    await logProjectActivity(project.id, "recurring", `${data.direction === "income" ? "Recurring income" : "Recurring cost"} added: ${data.label}`, scope.userId);
  }
  refresh();
  return { ok: true };
}

const paidFields = z.object({ id: z.uuid(), amount, paidOn: day });

/**
 * Marks one period of your own recurring item as paid: a cost becomes an
 * expense, income becomes project revenue, and the next due date moves on.
 */
export async function markRecurringPaid(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = paidFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };
  const { id, amount: paid, paidOn } = parsed.data;
  const d = await db(scope);
  const [ret] = await d
    .select()
    .from(retainers)
    .where(and(eq(retainers.id, id), eq(retainers.workspaceId, scope.workspaceId), isNull(retainers.dealId)));
  if (!ret) return { error: "Recurring item not found." };

  if (ret.direction === "cost") {
    const [expense] = await d
      .insert(expenses)
      .values({ workspaceId: scope.workspaceId, ownerId: scope.userId, projectId: ret.projectId, label: ret.label, category: ret.category, amount: paid, currency: ret.currency, spentOn: paidOn })
      .returning();
    if (ret.projectId) {
      await emitProjectEvent(scope, ret.projectId, { type: "expense.added", key: `expense:${expense.id}` });
      await sweepProject(scope, ret.projectId);
    }
  } else {
    if (!ret.projectId) return { error: "Link this income to a project first." };
    const [row] = await d
      .insert(projectRevenue)
      .values({ workspaceId: scope.workspaceId, ownerId: scope.userId, projectId: ret.projectId, amount: paid, currency: ret.currency, receivedOn: paidOn, kind: "subscription", note: ret.label })
      .returning();
    await logProjectActivity(ret.projectId, "revenue", `Subscription income: ${formatMoney(paid, ret.currency)}`, scope.userId);
    await emitProjectEvent(scope, ret.projectId, { type: "revenue.added", key: `revenue:${row.id}` });
    await sweepProject(scope, ret.projectId);
  }
  await advanceDue(ret);
  refresh();
  return { ok: true };
}

export async function setRetainerActive(id: string, active: boolean) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  await d.update(retainers).set({ active }).where(and(eq(retainers.id, id), eq(retainers.workspaceId, scope.workspaceId)));
  refresh();
}

export async function deleteRetainer(formData: FormData) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  await d
    .delete(retainers)
    .where(and(eq(retainers.id, String(formData.get("id"))), eq(retainers.workspaceId, scope.workspaceId)));
  refresh();
}

/** Deletes a retainer at once; the snapshot (with the payments it had) lets Undo put it back as it was. */
export async function removeRetainer(id: string) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  const linked = await d.select({ id: payments.id }).from(payments).where(and(eq(payments.retainerId, id), eq(payments.workspaceId, scope.workspaceId)));
  const [removed] = await d
    .delete(retainers)
    .where(and(eq(retainers.id, id), eq(retainers.workspaceId, scope.workspaceId)))
    .returning();
  refresh();
  return removed ? { ...removed, paymentIds: linked.map((p) => p.id) } : null;
}

export async function restoreRetainer(snapshot: Retainer & { paymentIds: string[] }) {
  const { scope } = await requireWorkspace();
  if (snapshot.dealId && !(await getDeal(scope, snapshot.dealId))) return;
  if (snapshot.projectId && !(await getProject(scope, snapshot.projectId))) return;
  const { paymentIds, ...row } = snapshot;
  const d = await db(scope);
  await d.insert(retainers).values({ ...row, workspaceId: scope.workspaceId, ownerId: scope.userId }).onConflictDoNothing();
  if (paymentIds.length) {
    await d.update(payments).set({ retainerId: row.id }).where(and(inArray(payments.id, paymentIds), eq(payments.workspaceId, scope.workspaceId)));
  }
  refresh();
}

// ---------- expenses ----------

const expenseFields = z.object({
  label: z.string().trim().min(1, "Describe the expense."),
  category: text,
  amount,
  currency: z.enum(CURRENCIES),
  spentOn: day,
  dealId: z.string().optional().transform((v) => (v ? v : null)),
  projectId: z.string().optional().transform((v) => (v ? v : null)),
});

export async function saveExpense(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = expenseFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };
  if (parsed.data.dealId && !(await getDeal(scope, parsed.data.dealId))) {
    return { error: "That lead no longer exists." };
  }
  if (parsed.data.projectId && !(await getProject(scope, parsed.data.projectId))) {
    return { error: "That project no longer exists." };
  }
  // Spent on a client deal counts toward its project too, and the other way round.
  const links = await linkContext(scope, parsed.data);
  const d = await db(scope);
  const [expense] = await d.insert(expenses).values({ ...parsed.data, ...links, workspaceId: scope.workspaceId, ownerId: scope.userId }).returning();
  let notice: string | undefined;
  if (expense.projectId) {
    notice = describeEffects(await emitProjectEvent(scope, expense.projectId, { type: "expense.added", key: `expense:${expense.id}` }));
    await sweepProject(scope, expense.projectId);
  }
  refresh();
  return { ok: true, notice };
}

export async function deleteExpense(id: string) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  const [removed] = await d
    .delete(expenses)
    .where(and(eq(expenses.id, id), eq(expenses.workspaceId, scope.workspaceId)))
    .returning();
  refresh();
  return removed ?? null;
}

export async function restoreExpense(snapshot: Expense) {
  const { scope } = await requireWorkspace();
  if (snapshot.dealId && !(await getDeal(scope, snapshot.dealId))) return;
  if (snapshot.projectId && !(await getProject(scope, snapshot.projectId))) return;
  const d = await db(scope);
  await d.insert(expenses).values({ ...snapshot, workspaceId: scope.workspaceId, ownerId: scope.userId }).onConflictDoNothing();
  refresh();
}
