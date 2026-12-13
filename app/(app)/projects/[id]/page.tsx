import type { TenantScope } from "@/lib/scope";
import { notFoundOrAccess } from "@/lib/access-gate";
import { Suspense } from "react";
import Link from "next/link";
import { AlertTriangle, ExternalLink, GitBranch, Plus, Trash2 } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { canSeePrices, withoutPrices } from "@/lib/prices";
import { listCustomFields } from "@/lib/custom-fields";
import type { CustomField } from "@/lib/custom-values";
import { CustomFieldsPanel } from "@/components/custom-fields-panel";
import { canSeeMoney } from "@/lib/team";
import { AssigneePicker } from "@/components/members";
import { getProjectDetails, listJobActivity, stageTasks, type ProjectDetails } from "@/lib/data-projects";
import { getClient } from "@/lib/data-clients";
import { getDeal, getDealDetails } from "@/lib/data";
import { googleConfigured, isGoogleConnected } from "@/lib/google";
import { formatDay, todayISO } from "@/lib/dates";
import { formatDuration } from "@/lib/duration";
import { formatBudget, formatMoney } from "@/lib/format";
import { daysToDeadline, PROJECT_KINDS, PROJECT_KIND_LABEL, PROJECT_STATUS_LABEL, type ProjectKind, type ProjectStatus } from "@/lib/projects";
import { CURRENCIES } from "@/lib/stages";
import type { Deal, ProjectStage } from "@/lib/db/schema";
import {
  addProjectStage,
  deleteProject,
  deleteProjectStage,
  renameProjectStage,
  shiftProjectStage,
  updateProject,
} from "@/app/actions/projects";
import { InlineEdit } from "@/components/inline-edit";
import { TaskForm } from "@/components/task-form";
import { TaskList, type TaskRow } from "@/components/task-list";
import { TimeEntryForm, TimeLog } from "@/components/time-parts";
import { StartTimerButton } from "@/components/timer-widget";
import { ProgressMeter } from "@/components/progress-meter";
import { KpiTile } from "@/components/home-tiles";
import { ProjectStageRail } from "@/components/projects/stage-rail";
import { StatusMenu } from "@/components/projects/status-menu";
import { StageEditor } from "@/components/projects/stage-editor";
import { OriginLead } from "@/components/projects/linked-deals";
import { RulesPanel } from "@/components/projects/rules";
import { ProjectTech } from "@/components/projects/project-tech";
import { JobActivity } from "@/components/projects/job-activity";
import { ContactBar, ContactChips } from "@/components/clients/contact-chips";
import { ProjectMoney } from "@/components/projects/project-money";
import { DealDocuments } from "@/components/deal-documents";
import { FilesSection } from "@/components/files/files-section";
import { DocumentsTab } from "@/components/documents-tab";
import { ColumnHeader } from "@/components/ui/column-header";
import { Scene } from "@/components/illustrations/scenes";
import { countAttachments, leadFileGroups, listAttachments } from "@/lib/data-attachments";
import { MeetingsTab } from "@/components/dossier/meetings";
import { DecisionsTab } from "@/components/dossier/decisions";
import { DealVault } from "@/components/dossier/time-vault";
import { recentRuns } from "@/lib/rules/run";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PageHeader, Section } from "@/components/ui/section";
import { Page } from "@/components/ui/page";
import { FigureStrip } from "@/components/ui/figure";
import { ModalButton } from "@/components/ui/modal";
import { DetailSkeleton } from "@/components/ui/skeletons";

export default function ProjectPage({ params, searchParams }: PageProps<"/projects/[id]">) {
  return (
    <Page>
      <Suspense fallback={<DetailSkeleton />}>
        <ProjectView params={params} searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

const CHIP =
  "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[13px] font-medium text-ink transition-colors hover:border-primary hover:text-primary";

// The daily work first; how the project is set up (stages, rules, tech, logins) lives under Setup.
const TABS = ["overview", "tasks", "money", "documents", "time", "notes", "setup"] as const;
type Tab = (typeof TABS)[number];
/** Tabs only client work has. Documents always shows: any project can hold files. */
const JOB_TABS: readonly Tab[] = [];
/** Older links, from before the tabs were merged. */
const OLD_TABS: Record<string, Tab> = {
  brief: "overview",
  activity: "notes",
  meetings: "notes",
  decisions: "notes",
  stages: "setup",
  rules: "setup",
  tech: "setup",
  vault: "setup",
};
const LABELS: Record<Tab, string> = {
  overview: "Overview",
  tasks: "Tasks",
  money: "Money",
  documents: "Documents",
  time: "Time",
  notes: "Notes",
  setup: "Setup",
};

async function ProjectView({ params, searchParams }: PageProps<"/projects/[id]">) {
  const { scope, workspace } = await requireWorkspace();
  const [{ id }, { tab: rawTab }] = await Promise.all([params, searchParams]);
  const today = todayISO();
  const now = new Date();
  const fetched = await getProjectDetails(scope, id, today, now);
  // In another team workspace: switch or ask to join (PQA.9).
  if (!fetched) return notFoundOrAccess(scope.userId, "project", id);
  // Members don't see prices: the project's price and spending limit are blanked for them (lib/prices.ts).
  const prices = canSeePrices(scope.role);
  const details = prices ? fetched : { ...fetched, project: withoutPrices(fetched.project, scope.role) };

  const { project, health } = details;
  const [client, found, fileCount] = await Promise.all([
    project.clientId ? getClient(scope, project.clientId) : undefined,
    Promise.all(details.deals.map((d) => getDeal(scope, d.id))),
    countAttachments(scope, { kind: "project", id: project.id }),
  ]);
  // The deals that sold this job: its money, documents, meetings and vault live on this page.
  const jobDeals = found.filter((d): d is Deal => !!d).map((d) => withoutPrices(d, scope.role));
  // Money is for owners and admins (P3.3).
  const visible = TABS.filter((t) => (jobDeals.length > 0 || !JOB_TABS.includes(t)) && (t !== "money" || canSeeMoney(scope.role)));
  const raw = typeof rawTab === "string" ? rawTab : "";
  const asked = OLD_TABS[raw] ?? raw;
  const tab: Tab = visible.includes(asked as Tab) ? (asked as Tab) : "overview";
  const counts: Partial<Record<Tab, number>> = { tasks: health.openTasks };
  const base = `/projects/${project.id}`;

  return (
    <>
      <PageHeader
        variant="detail"
        eyebrow={
          <>
            {PROJECT_KIND_LABEL[project.kind as ProjectKind] ?? project.kind}
            {client && (
              <>
                {" · For "}
                <Link href={`/clients/${client.id}`} className="text-primary hover:underline">{client.name}</Link>
              </>
            )}
          </>
        }
        title={project.name}
        action={
          <>
            <AssigneePicker kind="project" id={project.id} value={project.assigneeId} />
            <StartTimerButton projectId={project.id} dealTitle={project.name} />
            <ConfirmDialog
              trigger={<Trash2 size={16} aria-hidden />}
              triggerClassName="icon-btn hover:!bg-late-soft hover:!text-late"
              triggerLabel="Delete project"
              title={`Delete “${project.name}”?`}
              confirmLabel="Delete project"
              action={deleteProject}
              fields={{ id: project.id }}
            >
              This also deletes its{" "}
              {[
                `${details.stages.length} ${details.stages.length === 1 ? "stage" : "stages"}`,
                `${details.tasks.length} ${details.tasks.length === 1 ? "task" : "tasks"}`,
                details.revenue.length > 0 && `${details.revenue.length} income ${details.revenue.length === 1 ? "record" : "records"}`,
                fileCount > 0 && `${fileCount} ${fileCount === 1 ? "file" : "files"}`,
              ]
                .filter(Boolean)
                .join(", ")
                .replace(/, ([^,]*)$/, " and $1")}
              .
              {details.deals.length > 0 && ` ${details.deals.map((d) => `“${d.title}”`).join(", ")} and ${details.deals.length === 1 ? "its" : "their"} invoices stay.`}{" "}
              Expenses and time stay, unlinked. This can&apos;t be undone.
            </ConfirmDialog>
          </>
        }
      >
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StatusMenu projectId={project.id} status={project.status as ProjectStatus} />
          {project.repoUrl && (
            <a href={project.repoUrl} target="_blank" rel="noreferrer" className={CHIP}>
              <GitBranch size={14} aria-hidden /> Repo
            </a>
          )}
          {project.prodUrl && (
            <a href={project.prodUrl} target="_blank" rel="noreferrer" className={CHIP}>
              <ExternalLink size={14} aria-hidden /> Live
            </a>
          )}
          {client && <ContactChips email={client.email} phone={client.phone} whatsapp={client.whatsapp} />}
          {client && <ContactBar email={client.email} phone={client.phone} whatsapp={client.whatsapp} />}
        </div>
        <Facts details={details} showPrice={prices && (project.kind === "client" || jobDeals.length > 0)} prices={prices} />
      </PageHeader>

      <section aria-label="Stage" className="mb-6 border-y border-line py-5">
        <ProjectStageRail projectId={project.id} stages={details.stages} currentStageId={project.currentStageId} />
      </section>

      <Health details={details} today={today} base={base} prices={prices} />

      <nav aria-label="Project sections" className="tabs mt-8 mb-7">
        {visible.map((t) => (
          <Link key={t} href={t === "overview" ? base : `${base}?tab=${t}`} aria-current={t === tab ? "page" : undefined} scroll={false} className="tab">
            {LABELS[t]}
            {counts[t] ? <span className="num ml-1.5 rounded-full bg-tint px-1.5 text-[12px] text-muted">{counts[t]}</span> : null}
          </Link>
        ))}
      </nav>

      {tab === "overview" && (
        <Overview details={details} today={today} jobDeals={jobDeals} fields={await listCustomFields(scope, "project")} canSetUp={workspace.role === "owner" || workspace.role === "admin"} />
      )}
      {tab === "tasks" && <Tasks details={details} today={today} />}
      {tab === "money" && <ProjectMoney details={details} today={today} scope={scope} jobDeals={jobDeals} />}
      {tab === "time" && <Time details={details} today={today} />}
      {tab === "documents" && (
        <DocumentsTab
          written={
            jobDeals.length ? (
              jobDeals.map((deal) => <DealDocuments key={deal.id} deal={deal} scope={scope} title={jobDeals.length > 1 ? `Documents · ${deal.title}` : "Documents"} />)
            ) : (
              <section aria-labelledby="docs-none">
                <ColumnHeader id="docs-none" title="Documents" />
                <div className="flex items-start gap-3.5 rounded-2xl border border-line bg-tint/40 p-5">
                  <Scene kind="documents" className="h-11 w-[59px]" />
                  <div className="min-w-0">
                    <p className="font-display text-[16px] font-semibold">Written from a lead</p>
                    <p className="text-[13.5px] text-muted">
                      Proposals and contracts are filled from a lead&apos;s client, budget and milestones, and this project didn&apos;t start from one. Keep an existing contract or spec in Files.
                    </p>
                  </div>
                </div>
              </section>
            )
          }
          files={
            // The project's own files, then the ones its leads collected before it was won.
            <FilesSection
              target={{ kind: "project", id: project.id }}
              files={await listAttachments(scope, { kind: "project", id: project.id })}
              groups={await leadFileGroups(scope, jobDeals.map((d) => ({ id: d.id, title: d.title })))}
              empty={jobDeals.length ? "Specs, assets, logos and screenshots for this job. Files on its lead show here too." : "Specs, assets, logos and screenshots, or anything from an earlier version."}
            />
          }
        />
      )}
      {tab === "notes" && (
        <div className="space-y-12">
          <Section title="Notes and history" description="Calls, messages, decisions and everything that happened on this project.">
            <JobActivity projectId={project.id} items={await listJobActivity(scope, project.id)} deals={details.deals.map((d) => ({ id: d.id, title: d.title }))} />
          </Section>
          {jobDeals.length > 0 && <Meetings projectId={project.id} jobDeals={jobDeals} scope={scope} today={today} />}
        </div>
      )}
      {tab === "setup" && (
        <div className="space-y-12">
          <Section title="Stages" id="stages" description="Changes here only affect this project. Edit the templates in Settings → Processes.">
            <StageEditor
              stages={details.stages}
              currentId={project.currentStageId}
              rename={renameProjectStage}
              shift={shiftProjectStage}
              remove={deleteProjectStage}
              add={addProjectStage}
              addFields={{ projectId: project.id }}
              removeWarning="Its tasks stay on the project, without a stage."
            />
          </Section>
          <Section title="Rules" id="rules" description="Automations for this project only. New projects copy their process's rules from Settings → Processes.">
            <RulesPanel
              rules={details.rules}
              stages={details.stages.map((s) => s.name)}
              scope={{ projectId: project.id }}
              runs={await recentRuns(project.id)}
              readOnly={!canSeeMoney(scope.role)}
            />
          </Section>
          <ProjectTech project={project} />
          {jobDeals.length > 0 && (
            <Section title="Access and credentials" description="Logins for this project, kept encrypted. Unlock the vault to see them.">
              {jobDeals.map((deal) => (
                <DealVault key={deal.id} deal={deal} scope={scope} />
              ))}
            </Section>
          )}
        </div>
      )}
    </>
  );
}

function Facts({ details, showPrice, prices }: { details: ProjectDetails; showPrice: boolean; prices: boolean }) {
  const { project } = details;
  const id = project.id;
  return (
    <div className="-mx-2.5 mt-5 flex flex-wrap gap-x-2 gap-y-1">
      <InlineEdit dealId={id} action={updateProject} label="Deadline" value={project.deadline ? formatDay(project.deadline) : null} empty="Add deadline">
        <label htmlFor="pf-deadline" className="label">Deadline</label>
        <input id="pf-deadline" name="deadline" type="date" defaultValue={project.deadline ?? ""} className="input" />
      </InlineEdit>
      {showPrice && (
        <InlineEdit
          dealId={id}
          action={updateProject}
          label="Price"
          value={project.price ? formatMoney(project.price, project.currency) : null}
          empty="Add price"
          width="w-80"
        >
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <div>
              <label htmlFor="pf-price" className="label">What the client pays</label>
              <input id="pf-price" name="price" inputMode="decimal" defaultValue={project.price ?? ""} className="input num" />
            </div>
            <div>
              <label htmlFor="pf-pcur" className="label">Currency</label>
              <select id="pf-pcur" name="currency" defaultValue={project.currency} className="input">
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
          </div>
        </InlineEdit>
      )}
      {prices && (
      <InlineEdit
        dealId={id}
        action={updateProject}
        label="Spending limit"
        value={project.budget ? formatMoney(project.budget, project.currency) : null}
        empty="Add spending limit"
        width="w-80"
      >
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <div>
            <label htmlFor="pf-budget" className="label">Most you plan to spend</label>
            <input id="pf-budget" name="budget" inputMode="decimal" defaultValue={project.budget ?? ""} className="input num" />
          </div>
          <div>
            <label htmlFor="pf-cur" className="label">Currency</label>
            <select id="pf-cur" name="currency" defaultValue={project.currency} className="input">
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
        </div>
      </InlineEdit>
      )}
      <InlineEdit dealId={id} action={updateProject} label="Time estimate" value={project.estimateHours ? `${project.estimateHours}h` : null} empty="Add estimate">
        <label htmlFor="pf-hours" className="label">Hours</label>
        <input id="pf-hours" name="estimateHours" inputMode="numeric" defaultValue={project.estimateHours ?? ""} className="input num" />
      </InlineEdit>
      <InlineEdit dealId={id} action={updateProject} label="Started" value={project.startDate ? formatDay(project.startDate) : null} empty="Add start">
        <label htmlFor="pf-start" className="label">Start date</label>
        <input id="pf-start" name="startDate" type="date" defaultValue={project.startDate ?? ""} className="input" />
      </InlineEdit>
      <InlineEdit dealId={id} action={updateProject} label="Type" value={PROJECT_KIND_LABEL[project.kind as ProjectKind]}>
        <label htmlFor="pf-kind" className="label">Type</label>
        <select id="pf-kind" name="kind" defaultValue={project.kind} className="input">
          {PROJECT_KINDS.map((k) => <option key={k} value={k}>{PROJECT_KIND_LABEL[k]}</option>)}
        </select>
      </InlineEdit>
      <InlineEdit dealId={id} action={updateProject} label="Links" value={project.repoUrl || project.prodUrl ? "Repo, live site" : null} empty="Add links" width="w-80">
        <div className="space-y-2">
          <div>
            <label htmlFor="pf-repo" className="label">Repository</label>
            <input id="pf-repo" name="repoUrl" type="url" defaultValue={project.repoUrl ?? ""} className="input" placeholder="https://github.com/…" />
          </div>
          <div>
            <label htmlFor="pf-prod" className="label">Live site</label>
            <input id="pf-prod" name="prodUrl" type="url" defaultValue={project.prodUrl ?? ""} className="input" placeholder="https://…" />
          </div>
        </div>
      </InlineEdit>
    </div>
  );
}

function Health({ details, today, base, prices }: { details: ProjectDetails; today: string; base: string; prices: boolean }) {
  const { project, health } = details;
  // Once delivered (or in maintenance) the deadline no longer counts down.
  const due = daysToDeadline(project, today);
  const settled = due === null && !!project.deadline;
  const overBudget = project.budget ? health.spent > project.budget : false;
  const overTime = project.estimateHours ? health.minutes > project.estimateHours * 60 : false;
  const income = health.mrr > 0 ? health.mrr : health.revenue + health.clientPaid;
  return (
    // Phones: the numbers become a row you swipe through, like a widget strip.
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 max-md:-mx-4 max-md:flex max-md:snap-x max-md:snap-mandatory max-md:overflow-x-auto max-md:scroll-px-4 max-md:px-4 max-md:[scrollbar-width:none] max-md:[&>*]:w-[44%] max-md:[&>*]:shrink-0 max-md:[&>*]:snap-start">
      <KpiTile
        href={`${base}?tab=tasks`}
        label="Progress"
        value={`${health.progress}%`}
        sub={<ProgressMeter value={health.progress} max={100} label="Progress" tone={health.progress === 100 ? "good" : "primary"} className="mt-1.5" />}
      />
      <KpiTile
        href={`${base}?tab=tasks`}
        label="Late tasks"
        value={health.overdue}
        tone={health.overdue ? "text-late" : ""}
        sub={
          health.nextDue ? (
            <span className="text-muted">Next due {health.nextDue === today ? "today" : formatDay(health.nextDue)}</span>
          ) : (
            <span className="text-faint">{health.openTasks} open</span>
          )
        }
      />
      <KpiTile
        href={base}
        label="Deadline"
        value={settled ? (PROJECT_STATUS_LABEL[project.status as ProjectStatus] ?? "None") : due === null ? "None" : due < 0 ? `${-due}d late` : due === 0 ? "Today" : `${due}d left`}
        tone={due !== null && due < 0 ? "text-late" : due !== null && due <= 7 ? "text-due" : ""}
        sub={project.deadline ? <span className="text-muted">{settled ? `Deadline was ${formatDay(project.deadline)}` : formatDay(project.deadline)}</span> : undefined}
      />
      {prices && (
      <KpiTile
        href={`${base}?tab=money`}
        label={project.budget ? "Spent of limit" : "Spent"}
        value={formatMoney(health.spent, project.currency)}
        tone={overBudget ? "text-late" : ""}
        sub={
          project.budget ? (
            <span className={overBudget ? "inline-flex items-center gap-1 font-medium text-late" : "text-muted"}>
              {overBudget && <AlertTriangle size={12} aria-hidden />}
              of {formatMoney(project.budget, project.currency)}
            </span>
          ) : undefined
        }
      />
      )}
      <KpiTile
        href={`${base}?tab=${income ? "money" : "time"}`}
        label={health.mrr > 0 ? "MRR" : income ? "Income" : "Time logged"}
        value={income ? formatMoney(income, project.currency) : formatDuration(health.minutes)}
        tone={health.mrr > 0 ? "text-good" : overTime && !income ? "text-late" : ""}
        sub={
          income ? (
            <span className="text-muted">{formatDuration(health.minutes)} logged</span>
          ) : project.estimateHours ? (
            <span className={overTime ? "font-medium text-late" : "text-muted"}>of {project.estimateHours}h estimate</span>
          ) : undefined
        }
      />
    </div>
  );
}

function toRows(tasks: ProjectDetails["tasks"]): TaskRow[] {
  return tasks.map((t) => ({ id: t.id, title: t.title, done: t.done, dueDate: t.dueDate, pinnedToday: t.pinnedToday, priority: t.priority, assigneeId: t.assigneeId }));
}

function Overview({ details, today, jobDeals, fields, canSetUp }: { details: ProjectDetails; today: string; jobDeals: Deal[]; fields: CustomField[]; canSetUp: boolean }) {
  const { project, stage } = details;
  const next = stageTasks(details.tasks, stage)
    .filter((t) => !t.done)
    .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"))
    .slice(0, 6);
  const lateElsewhere = details.tasks.filter((t) => !t.done && t.dueDate && t.dueDate < today && t.stageId !== stage?.id);
  // The lead it was won from: the source and what was quoted.
  const origin = details.deals.map((d) => {
    const full = jobDeals.find((x) => x.id === d.id);
    const quote = full ? formatBudget(full.budgetMin, full.budgetMax, full.currency) : "";
    const note = [full?.source, quote ? `quoted ${quote}` : null].filter(Boolean).join(" · ");
    return { id: d.id, title: d.title, note: note || undefined };
  });

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-10">
        <Section
          title={stage ? `Next up in ${stage.name}` : "Next up"}
          action={<Link href={`/projects/${project.id}?tab=tasks`} className="btn btn-ghost btn-sm">All tasks</Link>}
        >
          <TaskForm projectId={project.id} stageId={stage?.id} idPrefix="ov-task" />
          <TaskList tasks={toRows(next)} today={today} showDeal={false} empty={stage ? `Nothing open in ${stage.name}. Move to the next stage when you're ready.` : "No open tasks."} />
          {lateElsewhere.length > 0 && (
            <div className="mt-6">
              <TaskList tasks={toRows(lateElsewhere)} today={today} showDeal={false} empty="" heading="Late in other stages" tone="late" />
            </div>
          )}
        </Section>
      </div>
      <aside className="space-y-8">
        <Section title="About">
          {project.description ? (
            <p className="whitespace-pre-line text-[14.5px]">{project.description}</p>
          ) : (
            <p className="text-faint">No description.</p>
          )}
          <div className="mt-2 -ml-2.5">
            <InlineEdit dealId={project.id} action={updateProject} label="Description" value={null} empty="Edit description" width="w-80">
              <label htmlFor="pf-desc" className="label">What is it?</label>
              <textarea id="pf-desc" name="description" rows={4} defaultValue={project.description ?? ""} className="input" />
            </InlineEdit>
          </div>
        </Section>
        {origin.length > 0 && (
          <Section title="How it started" description="The lead this project was won from.">
            <OriginLead leads={origin} />
          </Section>
        )}
        <CustomFieldsPanel entity="project" recordId={project.id} fields={fields} values={project.custom} canSetUp={canSetUp} />
      </aside>
    </div>
  );
}

function Tasks({ details, today }: { details: ProjectDetails; today: string }) {
  const { project } = details;
  const loose = stageTasks(details.tasks, null);
  const groups: (ProjectStage | null)[] = [...details.stages, ...(loose.length || !details.stages.length ? [null] : [])];
  return (
    <div className="space-y-10">
      {groups.map((s) => {
        const own = stageTasks(details.tasks, s);
        const open = own.filter((t) => !t.done).length;
        const isCurrent = s && s.id === project.currentStageId;
        return (
          <Section
            key={s?.id ?? "none"}
            id={`stage-${s?.id ?? "none"}`}
            title={
              <span className="flex items-center gap-2">
                {s ? s.name : "No stage"}
                {isCurrent && <span className="rounded-full bg-primary/10 px-2 py-px text-[12px] font-medium text-primary">Current</span>}
                {s?.completedAt && <span className="text-[12px] font-normal text-good">Done</span>}
              </span>
            }
            description={own.length ? `${own.length - open} of ${own.length} done` : undefined}
          >
            <TaskForm projectId={project.id} stageId={s?.id ?? null} idPrefix={`t-${s?.id ?? "none"}`} />
            <TaskList tasks={toRows(own)} today={today} showDeal={false} empty={s && !s.enteredAt ? "Its checklist is added when the project reaches this stage." : "No tasks."} />
          </Section>
        );
      })}
    </div>
  );
}

/** Meetings with the client and the decisions made, for each deal behind the job. */
async function Meetings({ projectId, jobDeals, scope, today }: { projectId: string; jobDeals: Deal[]; scope: TenantScope; today: string }) {
  const [connected, details] = await Promise.all([isGoogleConnected(scope), Promise.all(jobDeals.map((d) => getDealDetails(scope, d.id)))]);
  return (
    <div className="space-y-12">
      {jobDeals.map((deal, i) => {
        const found = details[i];
        if (!found) return null;
        return (
          <div key={deal.id} className="space-y-10">
            {jobDeals.length > 1 && <h2 className="heading">{deal.title}</h2>}
            <MeetingsTab dealId={deal.id} meetings={found.meetings} google={{ connected, available: googleConfigured(), returnTo: `/projects/${projectId}?tab=notes`, clientEmail: deal.email }} />
            <DecisionsTab dealId={deal.id} decisions={found.decisions} today={today} />
          </div>
        );
      })}
    </div>
  );
}

function Time({ details, today }: { details: ProjectDetails; today: string }) {
  const { project, health } = details;
  const entries = details.time.map((t) => ({
    id: t.id,
    dealId: null,
    dealTitle: null,
    projectId: null,
    projectName: null,
    taskTitle: null,
    description: t.description,
    startedAt: t.startedAt,
    endedAt: t.endedAt,
    minutes: t.minutes,
  }));
  return (
    <div className="space-y-8">
      <FigureStrip
        figures={[
          { label: "Time logged", value: formatDuration(health.minutes) },
          { label: "Estimate", value: project.estimateHours ? `${project.estimateHours}h` : "None" },
          {
            label: "Per hour, from income",
            value:
              health.minutes > 0 && health.revenue + health.clientPaid > 0
                ? `${formatMoney(Math.round((health.revenue + health.clientPaid) / (health.minutes / 60)), project.currency)}/h`
                : "No income yet",
          },
        ]}
      />
      <Section
        title="Log"
        action={
          <ModalButton className="btn btn-sm" trigger={<><Plus size={14} aria-hidden /> Add time</>} title="Add time by hand" description="For work you didn't time.">
            <TimeEntryForm today={today} projectId={project.id} />
          </ModalButton>
        }
      >
        <TimeLog entries={entries} today={today} showDeal={false} />
      </Section>
    </div>
  );
}
