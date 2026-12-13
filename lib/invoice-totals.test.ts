import { test } from "node:test";
import assert from "node:assert/strict";
import { inferKind, lineAmount, payStatus, priorDeposits, round2, sumPayments, summarizeInvoice } from "./invoice-totals";

test("standard invoice: unpaid, partly paid, paid, overpaid", () => {
  const unpaid = summarizeInvoice({ kind: "standard", total: 54000, projectTotal: null, paid: 0 });
  assert.equal(unpaid.balance, 54000);
  assert.equal(unpaid.status, "unpaid");

  const partial = summarizeInvoice({ kind: "standard", total: 180000, projectTotal: null, paid: 80000 });
  assert.equal(partial.paid, 80000);
  assert.equal(partial.balance, 100000);
  assert.equal(partial.status, "partial");

  const paid = summarizeInvoice({ kind: "standard", total: 54000, projectTotal: null, paid: 54000 });
  assert.equal(paid.balance, 0);
  assert.equal(paid.status, "paid");

  const over = summarizeInvoice({ kind: "standard", total: 1000, projectTotal: null, paid: 1200 });
  assert.equal(over.paid, 1000);
  assert.equal(over.balance, 0);
  assert.equal(over.overpaid, 200);
  assert.equal(over.status, "paid");
});

test("a zero invoice is never shown as paid", () => {
  assert.equal(payStatus(0, 0), "unpaid");
});

test("unknown kinds fall back to standard", () => {
  assert.equal(summarizeInvoice({ kind: "weird", total: 10, projectTotal: 100, paid: 0 }).kind, "standard");
});

test("deposit: share of the project, only with an explicit project total", () => {
  const d = summarizeInvoice({ kind: "deposit", total: 54000, projectTotal: 180000, paid: 0 });
  assert.equal(d.depositShare, 0.3);
  assert.equal(d.balance, 54000, "a deposit invoice bills the deposit, not the project");
  assert.equal(summarizeInvoice({ kind: "deposit", total: 54000, projectTotal: null, paid: 0 }).depositShare, null);
});

const prev = [
  { id: "a", number: "AOS-2026-001", issueDate: "2026-09-01", total: 54000, paid: 54000 },
  { id: "b", number: "AOS-2026-004", issueDate: "2026-10-01", total: 72000, paid: 30000 },
];

test("final: recap reaches this invoice's total without deducting it again", () => {
  const f = summarizeInvoice({ kind: "final", total: 54000, projectTotal: 180000, paid: 0, previous: prev });
  assert.equal(f.recap?.previousTotal, 126000);
  assert.equal(f.recap?.expectedBalance, 54000);
  assert.equal(f.recap?.mismatch, false);
  assert.deepEqual(f.recap?.previous.map((p) => p.status), ["paid", "partial"]);
  // Payments on earlier invoices never reduce this one.
  assert.equal(f.balance, 54000);
  assert.equal(f.status, "unpaid");
});

test("final: a total that doesn't add up is flagged", () => {
  const f = summarizeInvoice({ kind: "final", total: 60000, projectTotal: 180000, paid: 0, previous: prev });
  assert.equal(f.recap?.mismatch, true);
});

test("final without a project total has no recap", () => {
  assert.equal(summarizeInvoice({ kind: "final", total: 1, projectTotal: null, paid: 0, previous: prev }).recap, null);
});

test("prior deposits: same currency, not void, issued before, deposits only", () => {
  const me = { id: "z", number: "AOS-2026-009", issueDate: "2026-10-20", currency: "DZD" };
  const all = [
    { id: "a", number: "AOS-2026-001", issueDate: "2026-09-01", currency: "DZD", kind: "deposit", status: "sent" },
    { id: "v", number: "AOS-2026-002", issueDate: "2026-09-02", currency: "DZD", kind: "deposit", status: "void" },
    { id: "e", number: "AOS-2026-003", issueDate: "2026-09-03", currency: "EUR", kind: "deposit", status: "sent" },
    { id: "s", number: "AOS-2026-005", issueDate: "2026-09-04", currency: "DZD", kind: "standard", status: "sent" },
    { id: "l", number: "AOS-2026-010", issueDate: "2026-10-25", currency: "DZD", kind: "deposit", status: "sent" },
    { id: "t", number: "AOS-2026-008", issueDate: "2026-10-20", currency: "DZD", kind: "deposit", status: "draft" },
    { ...me, kind: "final", status: "draft" },
  ];
  assert.deepEqual(priorDeposits(me, all).map((i) => i.id), ["a", "t"]);
});

test("rounding to the cent", () => {
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(lineAmount({ quantity: 3, unitPrice: 0.1 }), 0.3);
  assert.equal(summarizeInvoice({ kind: "standard", total: 0.3, projectTotal: null, paid: 0.1 + 0.2 }).status, "paid");
});

test("kind inferred from milestones", () => {
  const ms = [
    { id: "1", amount: 54000, invoiceId: null as string | null },
    { id: "2", amount: 72000, invoiceId: null as string | null },
    { id: "3", amount: 54000, invoiceId: null as string | null },
  ];
  assert.deepEqual(inferKind([], ms), { kind: "standard", projectTotal: null });
  assert.deepEqual(inferKind(["1", "2", "3"], ms), { kind: "standard", projectTotal: null });
  assert.deepEqual(inferKind(["1"], ms), { kind: "deposit", projectTotal: 180000 });
  const later = ms.map((m) => (m.id === "3" ? m : { ...m, invoiceId: "inv" }));
  assert.deepEqual(inferKind(["3"], later), { kind: "final", projectTotal: 180000 });
});

// ---- payment status, deposits and the project balance ----

const pays = (...amounts: number[]) => amounts.map((amount) => ({ amount }));

test("sumPayments: empty and cent-safe", () => {
  assert.equal(sumPayments([]), 0);
  assert.equal(sumPayments(pays(0.1, 0.2)), 0.3);
});

test("status from several payments", () => {
  const full = summarizeInvoice({ kind: "standard", total: 90000, projectTotal: null, paid: sumPayments(pays(30000, 30000, 30000)) });
  assert.equal(full.status, "paid");
  assert.equal(full.balance, 0);

  const half = summarizeInvoice({ kind: "standard", total: 90000, projectTotal: null, paid: sumPayments(pays(20000, 25000)) });
  assert.equal(half.status, "partial");
  assert.equal(half.balance, 45000);

  const thirds = summarizeInvoice({ kind: "standard", total: 99999.99, projectTotal: null, paid: sumPayments(pays(33333.33, 33333.33, 33333.33)) });
  assert.equal(thirds.status, "paid");
  assert.equal(thirds.balance, 0);
});

test("paid deposit: invoice balance and project balance stay distinct", () => {
  const d = summarizeInvoice({ kind: "deposit", total: 90000, projectTotal: 300000, paid: 90000 });
  assert.equal(d.status, "paid");
  assert.equal(d.balance, 0);
  assert.equal(d.deposit?.amount, 90000);
  assert.equal(d.deposit?.share, 0.3);
  assert.equal(d.deposit?.projectPaid, 90000);
  assert.equal(d.deposit?.projectBalance, 210000);
  assert.equal(d.deposit?.projectOverpaid, 0);
});

test("unpaid deposit: nothing received on the project yet", () => {
  const d = summarizeInvoice({ kind: "deposit", total: 90000, projectTotal: 300000, paid: 0 });
  assert.equal(d.status, "unpaid");
  assert.equal(d.balance, 90000);
  assert.equal(d.deposit?.projectBalance, 300000);
});

test("second deposit counts earlier deposits' payments once", () => {
  const earlier = [{ id: "a", number: "AOS-2026-001", issueDate: "2026-09-01", total: 90000, paid: 90000 }];
  const d = summarizeInvoice({ kind: "deposit", total: 60000, projectTotal: 300000, paid: sumPayments(pays(15000, 5000)), previous: earlier });
  assert.equal(d.status, "partial");
  assert.equal(d.balance, 40000);
  assert.equal(d.deposit?.projectPaid, 110000);
  assert.equal(d.deposit?.projectBalance, 190000);
  assert.equal(d.deposit?.share, 0.2);
});

test("payments beyond the project total are an overpayment, never a negative balance", () => {
  const earlier = [{ id: "a", number: "AOS-2026-001", issueDate: "2026-09-01", total: 250000, paid: 250000 }];
  const d = summarizeInvoice({ kind: "deposit", total: 60000, projectTotal: 300000, paid: 60000, previous: earlier });
  assert.equal(d.deposit?.projectBalance, 0);
  assert.equal(d.deposit?.projectOverpaid, 10000);
});

test("no project total, standard and final invoices: no deposit block", () => {
  assert.equal(summarizeInvoice({ kind: "deposit", total: 90000, projectTotal: null, paid: 0 }).deposit, null);
  assert.equal(summarizeInvoice({ kind: "standard", total: 90000, projectTotal: 300000, paid: 0 }).deposit, null);
  assert.equal(summarizeInvoice({ kind: "final", total: 54000, projectTotal: 180000, paid: 0 }).deposit, null);
});
