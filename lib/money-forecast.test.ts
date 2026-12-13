import { test } from "node:test";
import assert from "node:assert/strict";
import { bookedJobs, buildForecast, type ForecastInvoice, type ForecastMilestone, type Job, type Received } from "./money-forecast";

const month = "2026-12";
const job = (over: Partial<Job> = {}): Job => ({ price: 1000, currency: "DZD", deadline: "2027-01-20", dealIds: ["d1"], projectId: "p1", ...over });
const forecast = (input: { jobs?: Job[]; invoices?: ForecastInvoice[]; milestones?: ForecastMilestone[]; received?: Received[]; leads?: { value: number; currency: string; deadline: string | null }[] }) =>
  buildForecast({ month, base: "DZD", rates: { EUR: 150 }, retainers: [], invoices: [], leads: [], jobs: [], milestones: [], received: [], ...input });
const booked = (f: ReturnType<typeof forecast>) => [...f.months.map((m) => m.booked), f.later.booked];

test("a priced project with nothing billed is expected in full on its deadline", () => {
  assert.deepEqual(booked(forecast({ jobs: [job()] })), [0, 1000, 0, 0]);
});

test("the payment plan's unbilled parts land on their own dates, the rest on the deadline", () => {
  const f = forecast({ jobs: [job()], milestones: [{ dealId: "d1", amount: 400, currency: "DZD", dueDate: "2026-12-10", invoiceId: null }] });
  assert.deepEqual(booked(f), [400, 600, 0, 0]);
});

test("an invoiced part of the plan counts as invoiced, not booked", () => {
  const f = forecast({
    jobs: [job()],
    milestones: [
      { dealId: "d1", amount: 400, currency: "DZD", dueDate: "2026-12-10", invoiceId: "i1" },
      { dealId: "d1", amount: 600, currency: "DZD", dueDate: "2027-02-01", invoiceId: null },
    ],
    invoices: [{ dealId: "d1", state: "sent", total: 400, paid: 0, currency: "DZD", issueDate: "2026-12-01", dueDate: "2026-12-15" }],
  });
  assert.deepEqual(booked(f), [0, 0, 600, 0]);
  assert.equal(f.months[0].invoices, 400);
});

test("what's invoiced or paid outside an invoice is taken off the price", () => {
  const f = forecast({
    jobs: [job({ price: 100 })],
    invoices: [{ dealId: "d1", state: "partial", total: 30, paid: 10, currency: "DZD", issueDate: "2026-12-01", dueDate: null }],
    received: [{ dealId: "d1", amount: 20, currency: "DZD" }],
  });
  assert.deepEqual(booked(f), [0, 50, 0, 0]);
  assert.equal(f.months[0].invoices, 20);
});

test("a paid-off project expects nothing more", () => {
  assert.deepEqual(booked(forecast({ jobs: [job()], received: [{ dealId: "d1", amount: 1000, currency: "DZD" }] })), [0, 0, 0, 0]);
});

test("a project with no lead counts its own income against the price", () => {
  const f = forecast({ jobs: [job({ dealIds: [] })], received: [{ projectId: "p1", amount: 300, currency: "DZD" }] });
  assert.deepEqual(booked(f), [0, 700, 0, 0]);
});

test("money due after three months, or with no date, goes to later instead of next month", () => {
  assert.deepEqual(booked(forecast({ jobs: [job({ deadline: "2027-05-01" })] })), [0, 0, 0, 1000]);
  assert.deepEqual(booked(forecast({ jobs: [job({ deadline: null })] })), [0, 0, 0, 1000]);
  const leads = forecast({ leads: [{ value: 500, currency: "DZD", deadline: "2027-05-01" }, { value: 200, currency: "DZD", deadline: "2027-01-03" }] });
  assert.deepEqual([...leads.months.map((m) => m.pipeline), leads.later.pipeline], [0, 200, 0, 500]);
});

test("a passed deadline that isn't paid is still expected, this month", () => {
  assert.deepEqual(booked(forecast({ jobs: [job({ deadline: "2026-10-01" })] })), [1000, 0, 0, 0]);
});

test("when less is left than the plan lists, the earliest parts are the settled ones", () => {
  const f = forecast({
    jobs: [job()],
    received: [{ dealId: "d1", amount: 500, currency: "DZD" }],
    milestones: [
      { dealId: "d1", amount: 500, currency: "DZD", dueDate: "2026-12-05", invoiceId: null },
      { dealId: "d1", amount: 500, currency: "DZD", dueDate: "2027-02-05", invoiceId: null },
    ],
  });
  assert.deepEqual(booked(f), [0, 0, 500, 0]);
});

test("foreign prices are converted to the base currency", () => {
  assert.deepEqual(booked(forecast({ jobs: [job({ price: 10, currency: "EUR" })] })), [0, 1500, 0, 0]);
});

const deal = (id: string, stage: string, projectId: string | null, budgetMax: number | null = null) => ({ id, stage, projectId, budgetMin: null, budgetMax, currency: "DZD", deadline: null });
const project = { id: "p1", price: 1000, currency: "DZD", deadline: "2027-01-20" };

test("a priced project counts once, with its won lead, never twice", () => {
  const jobs = bookedJobs([project], [deal("d1", "won", "p1", 800)]);
  assert.deepEqual(jobs.map((j) => [j.projectId, j.price, j.dealIds]), [["p1", 1000, ["d1"]]]);
});

test("a project whose leads are all still open, on hold or lost isn't booked yet", () => {
  assert.deepEqual(bookedJobs([project], [deal("d1", "proposal", "p1")]), []);
  assert.deepEqual(bookedJobs([project], [deal("d1", "lost", "p1")]), []);
});

test("a project with no lead, and a won lead with no priced project, are both booked", () => {
  const jobs = bookedJobs([project], [deal("d2", "won", null, 700), deal("d3", "won", null, null)]);
  assert.deepEqual(jobs.map((j) => [j.projectId, j.price, j.dealIds]), [["p1", 1000, []], [null, 700, ["d2"]]]);
});
