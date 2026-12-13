import { Suspense } from "react";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { ensureWonLeadsHaveProjects } from "@/lib/won";
import { listClientSummaries, type ClientSummary } from "@/lib/data-clients";
import { daysBetween, formatDay, relativeDay, todayISO } from "@/lib/dates";
import { formatMoney, initials } from "@/lib/format";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/section";
import { Page } from "@/components/ui/page";
import { UserPlus } from "lucide-react";
import { ListSkeleton } from "@/components/ui/skeletons";
import { CustomFieldChips } from "@/components/custom-fields-chips";
import { listCustomFields } from "@/lib/custom-fields";
import type { CustomField } from "@/lib/custom-values";

export const metadata = { title: "Clients" };

export default function ClientsPage() {
  return (
    <Page>
      <PageHeader title="Clients" description="The people and companies you work with: their details, projects, open leads and billing in one place." />
      <div data-tour="clients-list">
        <Suspense fallback={<ListSkeleton />}>
          <Roster />
        </Suspense>
      </div>
    </Page>
  );
}

const cols = "lg:grid-cols-[minmax(0,2fr)_9rem_6rem_11rem_8.5rem_8rem]";

async function Roster() {
  const { scope } = await requireWorkspace();
  const today = todayISO();
  await ensureWonLeadsHaveProjects(scope);
  const [{ rows: all, base }, fields] = await Promise.all([listClientSummaries(scope, today), listCustomFields(scope, "client")]);
  if (!all.length) {
    return (
      <EmptyState scene="leads" title="No clients yet" action={<Link href="/leads/new" className="btn btn-primary"><UserPlus size={15} aria-hidden /> New lead</Link>}>
        A client is added with their first lead.
      </EmptyState>
    );
  }

  // One list: people you deliver for first, nearest deadline first; then the ones with only leads, by last contact.
  const rows = [
    ...all.filter((r) => r.isClient).sort((a, b) => (a.nextDeadline ?? "9999").localeCompare(b.nextDeadline ?? "9999") || a.client.name.localeCompare(b.client.name)),
    ...all.filter((r) => !r.isClient).sort((a, b) => (b.lastContact?.getTime() ?? 0) - (a.lastContact?.getTime() ?? 0)),
  ];

  return (
    <div className="sheet overflow-hidden">
      <div aria-hidden className={`hidden border-b border-line px-4 py-2.5 text-[13px] font-medium text-muted lg:grid lg:gap-4 ${cols}`}>
        <span>Client</span>
        <span>Projects</span>
        <span>Open leads</span>
        <span>Billing</span>
        <span>Next deadline</span>
        <span>Last contact</span>
      </div>
      <ul>
        {rows.map((row) => (
          <ClientLine key={row.client.id} row={row} today={today} base={base} fields={fields} />
        ))}
      </ul>
    </div>
  );
}

function ClientLine({ row, today, base, fields }: { row: ClientSummary; today: string; base: string; fields: CustomField[] }) {
  const { client, isClient, jobs, liveJobs, leads, waiting, overdue, invoiced, nextDeadline, lastContact } = row;
  const due = nextDeadline ? daysBetween(today, nextDeadline) : null;
  const subtitle = [client.contactName && client.contactName !== client.name ? client.contactName : null, client.country].filter(Boolean).join(", ");

  return (
    <li className={`group relative grid grid-cols-1 items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3 last:border-b-0 hover:bg-tint/50 ${cols}`}>
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-tint font-display text-[13px] font-semibold text-primary">
          {initials(client.name)}
        </span>
        <div className="min-w-0">
          <Link href={`/clients/${client.id}`} className="block truncate font-semibold after:absolute after:inset-0 after:content-[''] group-hover:text-primary">
            {client.name}
          </Link>
          {!isClient && <span className="mt-0.5 inline-block rounded-md bg-tint px-1.5 text-[11.5px] font-medium text-muted">Leads only</span>}
          {subtitle && <p className="truncate text-[13px] text-muted">{subtitle}</p>}
          <CustomFieldChips fields={fields} values={client.custom} className="mt-1" />
        </div>
      </div>

      {/* Meta: one wrapped line on small screens, columns on large ones. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-12 text-[13px] lg:contents">
        <div>
          {jobs > 0 ? (
            <span className="font-medium">
              {jobs} {jobs === 1 ? "project" : "projects"}
              {liveJobs > 0 && <span className="font-normal text-muted"> · {liveJobs} live</span>}
            </span>
          ) : (
            <span className="text-faint">None yet</span>
          )}
        </div>
        <div className="num">{leads > 0 ? <span className="font-medium">{leads} open</span> : <span className="text-faint">None</span>}</div>
        <div className="num">
          {overdue > 0 ? (
            <span className="font-semibold text-late">{formatMoney(Math.round(waiting), base)} late</span>
          ) : waiting > 0 ? (
            <span className="font-medium text-due">{formatMoney(Math.round(waiting), base)} waiting</span>
          ) : invoiced > 0 ? (
            <span className="text-good">Paid up</span>
          ) : (
            <span className="text-faint">Not invoiced</span>
          )}
        </div>
        <div className="num">
          {due === null || !nextDeadline ? (
            <span className="text-faint">No deadline</span>
          ) : due < 0 ? (
            <span className="font-semibold text-late">{-due} {due === -1 ? "day" : "days"} late</span>
          ) : (
            <span className={due <= 7 ? "font-medium text-due" : "text-muted"}>Due {formatDay(nextDeadline)}</span>
          )}
        </div>
        <div className="text-muted">{lastContact ? relativeDay(todayISO(lastContact), today) : <span className="text-faint">Never</span>}</div>
      </div>
    </li>
  );
}
