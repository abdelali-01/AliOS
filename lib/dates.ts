// Calendar dates are plain "YYYY-MM-DD" strings in the app's time zone.
// Call these only after a request-time read (requireUser), never during prerender.

export const TIME_ZONE = process.env.APP_TIMEZONE || "Africa/Algiers";

export function todayISO(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(fromISO: string, toISO: string): number {
  const ms =
    new Date(`${toISO}T00:00:00Z`).getTime() -
    new Date(`${fromISO}T00:00:00Z`).getTime();
  return Math.round(ms / 86_400_000);
}

export function formatDay(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

/** A day with its year, for dates that can be a year away (renewals, records): "25 Nov 2027". */
export function formatFullDay(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

/** "today", "tomorrow", "in 3 days", "2 days ago" relative to today. */
export function relativeDay(iso: string, today: string): string {
  const diff = daysBetween(today, iso);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff === -1) return "yesterday";
  if (diff > 1 && diff < 7) return `in ${diff} days`;
  if (diff < -1 && diff > -14) return `${-diff} days ago`;
  return formatDay(iso);
}

/** "1 day", "3 days": counts read right in every label. */
export function countLabel(n: number, unit: string, units = `${unit}s`): string {
  return `${n} ${n === 1 ? unit : units}`;
}

/** For things with a due date: "2 days late", "today", or when it's due ("tomorrow", "in 3 days", "12 Nov"). */
export function dueLabel(iso: string, today: string): string {
  const diff = daysBetween(today, iso);
  if (diff < 0) return `${countLabel(-diff, "day")} late`;
  return relativeDay(iso, today);
}

/** For things that happened: "Just now", "5 min ago", "2 h ago", "Today, 14:05", "Yesterday", "3 days ago", "12 Oct". */
export function timeAgo(at: Date, now = new Date()): string {
  const minutes = Math.round((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 6) return `${Math.round(minutes / 60)} h ago`;
  const days = daysBetween(todayISO(at), todayISO(now));
  if (days === 0) return `Today, ${formatTime(at)}`;
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return formatDay(todayISO(at));
}

/** A month from "2026-10": "October", "October 2026", "Oct" or "Oct 26". */
export function formatMonth(ym: string, style: "long" | "short" = "long", withYear = false): string {
  return new Intl.DateTimeFormat("en-GB", {
    month: style,
    ...(withYear ? { year: style === "long" ? "numeric" : "2-digit" } : {}),
    timeZone: "UTC",
  }).format(new Date(`${ym.slice(0, 7)}-01T00:00:00Z`));
}

/** The date line at the top of Home and Today: "Thursday 23 October". */
export function formatLongDate(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: TIME_ZONE }).format(date);
}

export function formatTime(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TIME_ZONE,
  }).format(date);
}

export function formatDateTime(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TIME_ZONE,
  }).format(date);
}

/** Converts a <input type="datetime-local"> value in the app zone to a Date. */
export function fromLocalInput(value: string): Date {
  const asUtc = new Date(`${value}:00Z`);
  const offset = zoneOffsetMinutes(asUtc);
  return new Date(asUtc.getTime() - offset * 60_000);
}

export function toLocalInput(date: Date): string {
  const offset = zoneOffsetMinutes(date);
  return new Date(date.getTime() + offset * 60_000).toISOString().slice(0, 16);
}

function zoneOffsetMinutes(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asIfUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
  );
  return Math.round((asIfUtc - date.getTime()) / 60_000);
}

/** Midnight of a calendar day in the app zone, as a Date. */
export function startOfDay(iso: string): Date {
  return fromLocalInput(`${iso}T00:00`);
}

/** Minutes since local midnight, for placing things on a day timeline. */
export function minuteOfDay(date: Date): number {
  const [h, m] = toLocalInput(date).slice(11, 16).split(":").map(Number);
  return h * 60 + m;
}

/** The day weeks start on, by getUTCDay() (0 = Sunday): Saturday. */
export const WEEK_START = 6;

/** First day (Saturday) of the week containing `iso`. */
export function weekStartOf(iso: string): string {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return addDays(iso, -((dow - WEEK_START + 7) % 7));
}

export function weekdayShort(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}
