import { test } from "node:test";
import assert from "node:assert/strict";
import { isoWeek, isWeekend, monthGrid, periodRange, periodStart, periodTitle, stepPeriod } from "./periods";

test("period starts (weeks start on Saturday)", () => {
  assert.equal(periodStart("week", "2026-10-21"), "2026-10-17");
  assert.equal(periodStart("week", "2026-10-17"), "2026-10-17");
  assert.equal(periodStart("week", "2026-10-23"), "2026-10-17");
  assert.equal(periodStart("month", "2026-10-21"), "2026-10-01");
  assert.equal(periodStart("quarter", "2026-10-21"), "2026-10-01");
  assert.equal(periodStart("quarter", "2026-03-31"), "2026-01-01");
  assert.equal(periodStart("quarter", "2026-06-15"), "2026-04-01");
  assert.equal(periodStart("year", "2026-06-15"), "2026-01-01");
});

test("period ranges", () => {
  assert.deepEqual(periodRange("week", "2026-10-21"), { from: "2026-10-17", to: "2026-10-23" });
  assert.deepEqual(periodRange("month", "2026-02-10"), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(periodRange("month", "2028-02-10"), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(periodRange("quarter", "2026-11-30"), { from: "2026-10-01", to: "2026-12-31" });
  // A week across the new year.
  assert.deepEqual(periodRange("week", "2027-01-01"), { from: "2026-12-26", to: "2027-01-01" });
});

test("stepping", () => {
  assert.equal(stepPeriod("week", "2026-12-30", 1), "2027-01-02");
  assert.equal(stepPeriod("month", "2026-12-15", 1), "2027-01-01");
  assert.equal(stepPeriod("quarter", "2026-11-15", 1), "2027-01-01");
  assert.equal(stepPeriod("quarter", "2026-02-15", -1), "2025-10-01");
  assert.equal(stepPeriod("day", "2026-12-31", 1), "2027-01-01");
});

test("titles and week numbers", () => {
  assert.equal(periodTitle("quarter", "2026-10-20", "2026-10-20"), "Q4 2026");
  assert.equal(periodTitle("day", "2026-10-20", "2026-10-20"), "Today");
  // Saturday 17 to Friday 23 October is one week: 43.
  assert.equal(isoWeek("2026-10-17"), 43);
  assert.equal(isoWeek("2026-10-23"), 43);
  assert.equal(isoWeek("2027-01-01"), 53);
  assert.equal(isoWeek("2026-01-01"), 1);
});

test("month grid is whole Saturday-to-Friday weeks", () => {
  const days = monthGrid("2026-10");
  assert.equal(days[0], "2026-09-26");
  assert.equal(days.at(-1), "2026-11-06");
  assert.equal(days.length % 7, 0);
  const aug = monthGrid("2026-08"); // starts on a Saturday
  assert.equal(aug[0], "2026-08-01");
});

test("Friday is the weekend", () => {
  assert.equal(isWeekend("2026-10-23"), true);
  assert.equal(isWeekend("2026-10-24"), false);
  assert.equal(isWeekend("2026-10-25"), false);
});
