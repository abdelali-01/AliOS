import { Actor } from "@/components/actor";
import { notFoundOrAccess } from "@/lib/access-gate";
import { Suspense } from "react";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { withoutPrices } from "@/lib/prices";
import { ensureWonLeadsHaveProjects } from "@/lib/won";
import { getClientOverview } from "@/lib/data-clients";
import { companyOf } from "@/lib/data-clients";
import { daysBetween, formatDay, relativeDay, todayISO, countLabel, dueLabel } from "@/lib/dates";
import { formatBudget, formatMoney } from "@/lib/format";
import { CAN_BE_LATE, daysToDeadline, type ProjectStatus } from "@/lib/projects";
import { dealHref, leadHref, projectHref } from "@/lib/routes";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, Section } from "@/components/ui/section";
import { FigureStrip } from "@/components/ui/figure";
import { Page } from "@/components/ui/page";
import { StageBadge } from "@/components/status-badges";
import { getPipeline } from "@/lib/pipeline";
import { listCustomFields } from "@/lib/custom-fields";
import { CustomFieldsPanel } from "@/components/custom-fields-panel";
import { stageLabel, type Pipeline } from "@/lib/stages";
import { ProgressMeter } from "@/components/progress-meter";
import { StatusBadge } from "@/components/projects/status";
import { ContactBar, ContactChips } from "@/components/clients/contact-chips";
import { EditClientButton } from "@/components/clients/edit-client";
import { Collapsible } from "@/components/ui/collapsible";
import { DetailSkeleton } from "@/components/ui/skeletons";
import { FilesSection } from "@/components/files/files-section";
import { clientWorkFileGroups, listAttachments } from "@/lib/data-attachments";

export const metadata = { title: "Client" };

export default function ClientPage({ params }: PageProps<"/clients/[id]">) {
  return (
    <Page>
      <Suspense fallback={<DetailSkeleton />}>
        <ClientView params={params} />
      </Suspense>
    </Page>
  );
}

type Overview = NonNullable<Awaited<ReturnType<typeof getClientOverview>>>;

async function ClientView({ params }: Pick<PageProps<"/clients/[id]">, "params">) {
  const { scope, workspace } = await requireWorkspace();
  const { id } = await params;
  const today = todayISO();
  await ensureWonLeadsHaveProjects(scope);
  const [o, stages, fields] = await Promise.all([getClientOverview(scope, id, today), getPipeline(scope), listCustomFields(scope, "client")]);
  // In another team workspace: switch or ask to join (PQA.9).
  if (!o) return notFoundOrAccess(scope.userId, "client", id);
  const { client, base, unsetJobs, billing, totals, activity } = o;
  // Members don't see prices (lib/prices.ts): no project prices or lead budgets here.
  const jobs = o.jobs.map((j) => ({ ...j, project: withoutPrices(j.project, scope.role) }));
  const leads = o.leads.map((d) => withoutPrices(d, scope.role));
  const parked = o.parked.map((d) => withoutPrices(d, scope.role));

  const deadlines = [
    ...jobs.filter((j) => CAN_BE_LATE.includes(j.project.status as ProjectStatus)).map((j) => j.project.deadline),
    ...unsetJobs.map((x) => x.deadline),
  ]
    .filter((v): v is string => !!v)
    .sort();
  const next = deadlines[0] ?? null;
  const nextDays = next ? daysBetween(today, next) : null;
  const who = client.contactName && client.contactName !== client.name ? client.contactName : null;
  const m = (n: number) => formatMoney(Math.round(n), base);

  return (
    <>
      <PageHeader
        variant="detail"
        eyebrow="Client"
        title={client.name}
        action={
          <>
            <Link href={`/leads/new?client=${client.id}`} className="btn">
              <UserPlus size={15} aria-hidden /> New lead
            </Link>
            <EditClientButton client={client} />
          </>
        }
      >
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {who && <span className="mr-1 text-[15px] text-muted">{who}</span>}
          <ContactChips email={client.email} phone={client.phone} whatsapp={client.whatsapp} />
          <ContactBar email={client.email} phone={client.phone} whatsapp={client.whatsapp} />
        </div>
      </PageHeader>

      <FigureStrip
        className="mb-10"
        figures={[
          {
            label: "Waiting to be paid",
            value: m(totals.waiting),
            sub: totals.overdue > 0 ? `${countLabel(totals.overdue, "invoice")} late` : "Nothing late",
            tone: totals.overdue > 0 ? "late" : undefined,
          },
          { label: "Received so far", value: m(totals.received), sub: totals.invoiced > 0 ? `of ${m(totals.invoiced)} invoiced` : "Nothing invoiced yet" },
          {
            label: "Next deadline",
            value: next ? formatDay(next) : "None",
            sub: nextDays === null ? "No live project has one" : dueLabel(next!, today),
            tone: nextDays !== null && nextDays < 0 ? "late" : nextDays !== null && nextDays <= 7 ? "due" : undefined,
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-10">
          <Section id="projects" title="Projects" description="The work you deliver for them. Each project has its own page for stages, tasks, time and money.">
            <Jobs o={o} today={today} stages={stages} />
          </Section>

          {(leads.length > 0 || parked.length > 0) && (
            <Section id="leads" title="Open leads" description="Not won yet. A lead becomes a project when you win it.">
              <Leads leads={leads} parked={parked} today={today} stages={stages} />
            </Section>
          )}

          <FilesSection
            target={{ kind: "client", id: client.id }}
            files={await listAttachments(scope, { kind: "client", id: client.id })}
            groups={await clientWorkFileGroups(scope, client.id)}
            empty="Their brand kit, legal papers, or files from work done before AliOS. Files on their leads and projects show here too."
          />

          <Section id="billing" title="Billing" description="Per project, in its own currency. The cards above add it all up in your base currency.">
            {billing.length === 0 ? (
              <EmptyState compact title="Nothing invoiced yet.">Create an invoice from a project&apos;s Money tab.</EmptyState>
            ) : (
              <div className="sheet overflow-x-auto">
                <table className="stack w-full text-left">
                  <thead className="border-b border-line text-[13px] font-medium text-muted">
                    <tr>
                      <th className="px-4 py-2.5">Project</th>
                      <th className="px-4 py-2.5 text-right">Invoiced</th>
                      <th className="px-4 py-2.5 text-right">Received</th>
                      <th className="px-4 py-2.5 text-right">Waiting</th>
                    </tr>
                  </thead>
                  <tbody>
                    {billing.map(({ deal, title, money }) => (
                      <tr key={deal.id} className="group relative border-b border-line last:border-b-0 hover:bg-tint/60">
                        <td className="px-4 py-2.5">
                          <Link href={leadHref(deal, "money")} className="font-medium after:absolute after:inset-0 after:content-[''] group-hover:text-primary">{title}</Link>
                        </td>
                        <td data-label="Invoiced" className="num px-4 py-2.5 text-right">{formatMoney(money.invoiced, money.currency)}</td>
                        <td data-label="Received" className="num px-4 py-2.5 text-right">{formatMoney(money.received, money.currency)}</td>
                        <td data-label="Waiting" className="num px-4 py-2.5 text-right">
                          {money.waiting > 0 ? (
                            <span className={money.overdue > 0 ? "font-semibold text-late" : "font-medium text-due"}>{formatMoney(money.waiting, money.currency)}</span>
                          ) : (
                            <span className="text-faint">0</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </div>

        <aside className="min-w-0 space-y-10">
          <Details client={client} />
          <CustomFieldsPanel entity="client" recordId={client.id} fields={fields} values={client.custom} canSetUp={workspace.role === "owner" || workspace.role === "admin"} boxed />
          {activity.length > 0 && (
            <Section id="activity" title="Recent activity">
              <ul>
                {activity.map((a) => (
                  <li key={a.id} className="border-b border-line py-2.5 text-[13.5px] last:border-b-0">
                    <p>{a.body}</p>
                    <p className="text-[12px] text-muted">
                      <Actor name={a.actorName} /> · <Link href={leadHref({ id: a.dealId, projectId: a.projectId })} className="hover:text-primary">{a.dealTitle}</Link> · {relativeDay(todayISO(a.createdAt), today)}
                    </p>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </aside>
      </div>
    </>
  );
}

function Jobs({ o, today, stages }: { o: Overview; today: string; stages: Pipeline }) {
  const { jobs, unsetJobs } = o;
  if (!jobs.length && !unsetJobs.length) {
    return <EmptyState compact title="No projects yet.">When you win a lead it becomes a project here.</EmptyState>;
  }
  return (
    <ul className="sheet divide-y divide-line">
      {jobs.map(({ project, stage, stages, health }) => {
        const due = daysToDeadline(project, today);
        const idx = stage ? stages.findIndex((s) => s.id === stage.id) : -1;
        return (
          <li key={project.id} className="group relative grid grid-cols-1 items-center gap-x-4 gap-y-2 px-4 py-3.5 hover:bg-tint/50 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_9rem]">
            <div className="min-w-0">
              <Link href={projectHref(project.id)} className="block truncate font-semibold after:absolute after:inset-0 after:content-[''] group-hover:text-primary">
                {project.name}
              </Link>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
                <StatusBadge status={project.status as ProjectStatus} />
                {stage ? <span>{stage.name} · stage {idx + 1} of {stages.length}</span> : <span>No stages</span>}
              </p>
            </div>
            <div className="min-w-0">
              <p className="num mb-1 text-[12.5px] font-semibold">{health.progress}%</p>
              <ProgressMeter value={health.progress} max={100} label={`${project.name}: progress`} tone={health.progress === 100 ? "good" : "primary"} />
            </div>
            <div className="num text-[13px] sm:text-right">
              {project.price != null && <p className="font-medium">{formatMoney(project.price, project.currency)}</p>}
              {due === null ? (
                <p className="text-faint">No deadline</p>
              ) : due < 0 ? (
                <p className="font-semibold text-late">{-due} {due === -1 ? "day" : "days"} late</p>
              ) : (
                <p className={due <= 7 ? "font-medium text-due" : "text-muted"}>Due {formatDay(project.deadline)}</p>
              )}
            </div>
          </li>
        );
      })}
      {unsetJobs.map((deal) => (
        <li key={deal.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
          <div className="min-w-0 flex-1">
            <Link href={dealHref(deal.id)} className="block truncate font-semibold hover:text-primary">{deal.title}</Link>
            <p className="mt-0.5 flex items-center gap-2 text-[13px] text-muted">
              <StageBadge stage={deal.stage} label={stageLabel(stages, deal.stage)} /> Won, but its project isn&apos;t set up yet.
            </p>
          </div>
          <Link href={dealHref(deal.id)} className="btn btn-sm">Set up the project</Link>
        </li>
      ))}
    </ul>
  );
}

function Leads({ leads, parked, today, stages }: { leads: Overview["leads"]; parked: Overview["parked"]; today: string; stages: Pipeline }) {
  const row = (d: Overview["leads"][number], dim = false) => {
    const budget = formatBudget(d.budgetMin, d.budgetMax, d.currency);
    const late = d.nextFollowUpAt && d.nextFollowUpAt < today;
    return (
      <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
        <Link href={dealHref(d.id)} className={`min-w-0 flex-1 truncate font-semibold hover:text-primary ${dim ? "text-muted" : ""}`}>{d.title}</Link>
        <StageBadge stage={d.stage} label={stageLabel(stages, d.stage)} />
        {budget && <span className="num text-[13px] text-muted">{budget}</span>}
        {d.nextFollowUpAt && !dim && (
          <span className={`num text-[13px] ${late ? "font-medium text-late" : "text-muted"}`}>Follow up {relativeDay(d.nextFollowUpAt, today)}</span>
        )}
      </li>
    );
  };
  return (
    <div className="space-y-3">
      {leads.length > 0 && <ul className="sheet divide-y divide-line">{leads.map((d) => row(d))}</ul>}
      {parked.length > 0 && (
        <Collapsible summary="On hold and lost" count={parked.length}>
          <ul className="sheet divide-y divide-line">{parked.map((d) => row(d, true))}</ul>
        </Collapsible>
      )}
    </div>
  );
}

function Details({ client }: { client: Overview["client"] }) {
  const company = companyOf(client);
  const rows: [string, string | null][] = [
    ["Company", company],
    ["Contact", client.contactName],
    ["Email", client.email],
    ["Phone", client.phone],
    ["WhatsApp", client.whatsapp],
    ["Country", client.country],
    ["Documents in", client.language === "en" ? "English" : "French"],
  ];
  const legal: [string, string | null][] = [
    ["Address", client.address],
    ["NIF", client.nif],
    ["NIS", client.nis],
    ["RC", client.rc],
    ["AI", client.ai],
  ];
  const shown = (list: [string, string | null][]) => list.filter(([, v]) => v);
  return (
    <section aria-labelledby="details-h" className="sheet space-y-5 p-4">
      <div>
        <h2 id="details-h" className="heading mb-2">Details</h2>
        <dl className="space-y-1.5 text-[13.5px]">
          {shown(rows).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4">
              <dt className="shrink-0 text-muted">{k}</dt>
              <dd className="min-w-0 break-words text-right">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      {shown(legal).length > 0 && (
        <div>
          <h3 className="mb-2 font-sans text-[13px] font-semibold text-muted">Legal</h3>
          <dl className="space-y-1.5 text-[13.5px]">
            {shown(legal).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="shrink-0 text-muted">{k}</dt>
                <dd className="num min-w-0 break-words text-right whitespace-pre-line">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {client.notes && (
        <div>
          <h3 className="mb-2 font-sans text-[13px] font-semibold text-muted">Notes</h3>
          <p className="text-[13.5px] whitespace-pre-line">{client.notes}</p>
        </div>
      )}
    </section>
  );
}
