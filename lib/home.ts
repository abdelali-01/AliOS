import { daysBetween } from "./dates";
import { recurringHref } from "./money";
import { taskHref } from "./routes";

export type NeedKind = "task" | "followup" | "invoice" | "deadline" | "retainer" | "renewal";

export type Need = {
  key: string;
  kind: NeedKind;
  title: string;
  /** The project or client it belongs to. */
  context: string | null;
  href: string;
  /** Days from today: negative is late, 0 is today. */
  days: number;
  /** "3 days late", "Due today", "Renews in 9 days"… */
  label: string;
  /** Who a task is assigned to (P3.4). */
  assigneeId?: string | null;
};

type Inputs = {
  today: string;
  tasks: { task: { id: string; title: string; dueDate: string | null; dealId: string | null; projectId: string | null; assigneeId?: string | null }; dealTitle: string | null }[];
  followUps: { deal: { id: string; title: string; contactName: string | null; nextFollowUpAt: string | null }; reason: string }[];
  invoices: { id: string; number: string; dealTitle: string; dueDate: string | null; total: number; paid: number; currency: string }[];
  deadlines: { id: string; title: string; deadline: string | null }[];
  retainers: {
    retainer: { id: string; label: string; dealId: string | null; projectId: string | null; direction: string; nextDueDate: string; amount: number; currency: string };
    dealTitle: string | null;
    projectName?: string | null;
  }[];
  renewals: { id: string; label: string; renewsOn: string | null; dealTitle: string | null }[];
  projects?: { id: string; name: string; deadline: string | null }[];
};

/** Days late or until, in words. */
function when(days: number, dueWord: string) {
  if (days < 0) return `${-days} ${days === -1 ? "day" : "days"} late`;
  if (days === 0) return `${dueWord} today`;
  if (days === 1) return `${dueWord} tomorrow`;
  return `${dueWord} in ${days} days`;
}

/**
 * Everything that needs attention now, from every corner of AliOS, in one
 * list: late things first, then whatever is due soonest.
 */
export function needsYou({ today, tasks, followUps, invoices, deadlines, retainers, renewals, projects = [] }: Inputs, horizon = 3): Need[] {
  const out: Need[] = [];

  for (const { task, dealTitle } of tasks) {
    if (!task.dueDate || task.dueDate >= today) continue;
    const days = daysBetween(today, task.dueDate);
    out.push({ key: `t-${task.id}`, kind: "task", title: task.title, context: dealTitle, href: taskHref(task), days, label: when(days, "Due"), assigneeId: task.assigneeId });
  }
  for (const { deal, reason } of followUps) {
    if (reason !== "due" || !deal.nextFollowUpAt) continue;
    const days = daysBetween(today, deal.nextFollowUpAt);
    out.push({
      key: `f-${deal.id}`,
      kind: "followup",
      title: `Follow up with ${deal.contactName ?? deal.title}`,
      context: deal.title,
      href: `/leads/${deal.id}`,
      days,
      label: days < 0 ? when(days, "") : "Follow up today",
    });
  }
  for (const inv of invoices) {
    if (!inv.dueDate) continue;
    const days = daysBetween(today, inv.dueDate);
    out.push({
      key: `i-${inv.id}`,
      kind: "invoice",
      // No amounts: this list shows on Home, where money stays out of sight.
      title: `Chase ${inv.number}, unpaid`,
      context: inv.dealTitle,
      href: `/money/invoices/${inv.id}`,
      days,
      label: when(days, "Due"),
    });
  }
  for (const deal of deadlines) {
    if (!deal.deadline) continue;
    const days = daysBetween(today, deal.deadline);
    if (days > horizon) continue;
    out.push({ key: `d-${deal.id}`, kind: "deadline", title: `Deliver ${deal.title}`, context: null, href: `/leads/${deal.id}`, days, label: when(days, "Due") });
  }
  for (const p of projects) {
    if (!p.deadline) continue;
    const days = daysBetween(today, p.deadline);
    if (days > horizon) continue;
    out.push({ key: `p-${p.id}`, kind: "deadline", title: `Deliver ${p.name}`, context: null, href: `/projects/${p.id}`, days, label: when(days, "Due") });
  }
  for (const { retainer: r, dealTitle, projectName } of retainers) {
    const days = daysBetween(today, r.nextDueDate);
    if (days > horizon) continue;
    // A client is billed; your own costs are paid; your own income is recorded once it lands.
    const verb = r.dealId ? "Bill" : r.direction === "cost" ? "Pay" : "Record";
    out.push({
      key: `r-${r.id}`,
      kind: "retainer",
      title: `${verb} ${r.label}`,
      context: dealTitle ?? projectName ?? null,
      href: recurringHref(r),
      days,
      label: when(days, "Due"),
    });
  }
  for (const v of renewals) {
    if (!v.renewsOn) continue;
    const days = daysBetween(today, v.renewsOn);
    out.push({ key: `v-${v.id}`, kind: "renewal", title: `Renew ${v.label}`, context: v.dealTitle, href: "/vault", days, label: days < 0 ? when(days, "") : when(days, "Renews") });
  }

  return out.sort((a, b) => a.days - b.days);
}
