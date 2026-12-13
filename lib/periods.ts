// Calendar periods (day, week, month, quarter, year) as "YYYY-MM-DD" ranges.
// Weeks start on Saturday (WEEK_START in ./dates). Pure functions: safe on the server and in the browser.

import { addDays, weekStartOf } from "./dates";

export type Span = "day" | "week" | "month" | "quarter" | "year";

/** Periods that can hold goals and reviews. */
export const GOAL_PERIODS = ["quarter", "month", "week"] as const;
export type GoalPeriod = (typeof GOAL_PERIODS)[number];

export const PLAN_VIEWS = ["day", "week", "month", "quarter"] as const;
export type PlanView = (typeof PLAN_VIEWS)[number];

/** Over this many open tasks, or this many meeting minutes, a day is full. */
export const FULL_TASKS = 6;
export const FULL_MEETING_MIN = 240;

/** Days off, by getUTCDay() (0 = Sunday). Friday is the weekend here. */
export const WEEKEND_DAYS: readonly number[] = [5];

export function isWeekend(iso: string): boolean {
  return WEEKEND_DAYS.includes(new Date(`${iso}T00:00:00Z`).getUTCDay());
}

export const PERIOD_LABEL: Record<Span, string> = { day: "Day", week: "Week", month: "Month", quarter: "Quarter", year: "Year" };

/** "2026-10" plus n months. */
export function shiftMonth(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** First day of the period that contains `iso`. */
export function periodStart(span: Span, iso: string): string {
  if (span === "day") return iso;
  if (span === "week") return weekStartOf(iso);
  if (span === "month") return `${iso.slice(0, 7)}-01`;
  if (span === "quarter") {
    const m = Number(iso.slice(5, 7));
    const q = Math.floor((m - 1) / 3) * 3 + 1;
    return `${iso.slice(0, 4)}-${String(q).padStart(2, "0")}-01`;
  }
  return `${iso.slice(0, 4)}-01-01`;
}

/** First and last day of the period that contains `iso`, inclusive. */
export function periodRange(span: Span, iso: string): { from: string; to: string } {
  const from = periodStart(span, iso);
  if (span === "day") return { from, to: from };
  if (span === "week") return { from, to: addDays(from, 6) };
  const months = span === "month" ? 1 : span === "quarter" ? 3 : 12;
  return { from, to: addDays(`${shiftMonth(from.slice(0, 7), months)}-01`, -1) };
}

/** The same period `dir` steps before or after, as its first day. */
export function stepPeriod(span: Span, iso: string, dir: number): string {
  const start = periodStart(span, iso);
  if (span === "day") return addDays(start, dir);
  if (span === "week") return addDays(start, 7 * dir);
  const months = span === "month" ? 1 : span === "quarter" ? 3 : 12;
  return `${shiftMonth(start.slice(0, 7), months * dir)}-01`;
}

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

export function quarterOf(iso: string): number {
  return Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1;
}

/** ISO 8601 number of the week's Monday, so a Saturday-to-Friday week keeps one number. */
export function isoWeek(iso: string): number {
  const thursday = addDays(weekStartOf(iso), 5);
  const jan1 = `${thursday.slice(0, 4)}-01-01`;
  const days = Math.round((Date.parse(`${thursday}T00:00:00Z`) - Date.parse(`${jan1}T00:00:00Z`)) / 86_400_000);
  return Math.floor(days / 7) + 1;
}

/** A heading for the period, e.g. "19 Oct – 25 Oct 2026" or "Q4 2026". */
export function periodTitle(span: Span, iso: string, today: string): string {
  if (span === "day") return iso === today ? "Today" : fmt(iso, { weekday: "long", day: "numeric", month: "long" });
  if (span === "week") {
    const from = weekStartOf(iso);
    return `${fmt(from, { day: "numeric", month: "short" })} – ${fmt(addDays(from, 6), { day: "numeric", month: "short", year: "numeric" })}`;
  }
  if (span === "month") return fmt(iso, { month: "long", year: "numeric" });
  if (span === "quarter") return `Q${quarterOf(iso)} ${iso.slice(0, 4)}`;
  return iso.slice(0, 4);
}

/** A short name, e.g. "Week 43", "October", "Q4". */
export function periodName(span: GoalPeriod, iso: string): string {
  if (span === "week") return `Week ${isoWeek(iso)}`;
  if (span === "month") return fmt(iso, { month: "long" });
  return `Q${quarterOf(iso)}`;
}

/** Every day of a month's calendar grid: whole Saturday-to-Friday weeks. */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const end = addDays(weekStartOf(last), 6);
  const days: string[] = [];
  for (let d = weekStartOf(first); d <= end; d = addDays(d, 1)) days.push(d);
  return days;
}

/** The days from `from` to `to`, inclusive. */
export function daysIn(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
}

/** How far through the period `today` is, from 0 to 1. */
export function periodProgress(span: Span, iso: string, today: string): number {
  const { from, to } = periodRange(span, iso);
  if (today < from) return 0;
  if (today > to) return 1;
  const total = daysIn(from, to).length;
  return daysIn(from, today).length / total;
}
