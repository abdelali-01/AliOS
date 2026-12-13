import { Suspense } from "react";
import Link from "next/link";
import { AlertTriangle, Clock, ExternalLink, GitBranch } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { canSeePrices, withoutPrices } from "@/lib/prices";
import { Assignee } from "@/components/members";
import { listProjects, projectSetup, type ProjectRow } from "@/lib/data-projects";
import { CustomFieldChips } from "@/components/custom-fields-chips";
import { listCustomFields } from "@/lib/custom-fields";
import { showCustomValue, type CustomField } from "@/lib/custom-values";
import { ensureWonLeadsHaveProjects } from "@/lib/won";
import { formatDay, todayISO } from "@/lib/dates";
import { formatDuration } from "@/lib/duration";
import { formatMoney } from "@/lib/format";
import { daysToDeadline, LIVE_STATUSES, PROJECT_KINDS, PROJECT_KIND_LABEL, PROJECT_STATUS_LABEL, type ProjectKind, type ProjectStatus } from "@/lib/projects";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/section";
import { UsageNudge } from "@/components/billing/usage-nudge";
import { Page } from "@/components/ui/page";
import { ProgressMeter } from "@/components/progress-meter";
import { NewProjectButton } from "@/components/projects/new-project";
import { StatusBadge } from "@/components/projects/status";
import { Segmented } from "@/components/ui/segmented";
import { Collapsible } from "@/components/ui/collapsible";
import { ListSkeleton } from "@/components/ui/skeletons";
import { Group, Row } from "@/components/mobile/grouped-list";

export const metadata = { title: "Projects" };

export default function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  return (
    <Page>
      <Suspense fallback={<ListSkeleton header />}>
        <Board searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function Board({ searchParams }: Pick<PageProps<"/projects">, "searchParams">) {
  const { scope } = await requireWorkspace();
  const today = todayISO();
  await ensureWonLeadsHaveProjects(scope);
  // Members don't see prices (lib/prices.ts): no price, limit, spend or income on their cards.
  const prices = canSeePrices(scope.role);
  const [{ kind: raw, new: openNew }, all, { templates: choices, currency }, fields] = await Promise.all([
    searchParams,
    listProjects(scope, today).then((rows) =>
      prices ? rows : rows.map((r) => ({ ...r, project: withoutPrices(r.project, scope.role), health: { ...r.health, spent: 0, revenue: 0, clientPaid: 0, mrr: 0 } })),
    ),
    projectSetup(scope),
    listCustomFields(scope, "project"),
  ]);
  const newButton = <NewProjectButton templates={choices} currency={currency} defaultOpen={openNew === "1"} prices={prices} />;

  const header = (
    <>
    <div data-tour="projects-main">
    <PageHeader
      title="Projects"
      description="Your products, business goals and client delivery, each running on its own process."
      action={
        <>
          <Link href="/settings/processes" className="btn">Edit processes</Link>
          {newButton}
        </>
      }
    />
    </div>
    {/* From 80% of open projects: a heads-up before the limit (P5.9). */}
    <Suspense>
      <UsageNudge limit="projects" />
    </Suspense>
    </>
  );

  if (!all.length) {
    return (
      <>
        {header}
        <EmptyState scene="tasks" title="No projects yet" action={<NewProjectButton templates={choices} currency={currency} prices={prices} />}>
          Start one from a process like “SaaS product” and its stages and checklist are ready to go.
        </EmptyState>
      </>
    );
  }

  const kind = PROJECT_KINDS.includes(raw as ProjectKind) ? (raw as ProjectKind) : null;
  const rows = all.filter((r) => !kind || r.project.kind === kind);
  const live = rows
    .filter((r) => LIVE_STATUSES.includes(r.project.status as ProjectStatus))
    .sort((a, b) => urgency(a, today) - urgency(b, today));
  const closed = rows.filter((r) => !LIVE_STATUSES.includes(r.project.status as ProjectStatus));
  const filters: [ProjectKind | null, string, number][] = [
    [null, "All", all.length],
    ...PROJECT_KINDS.map((k): [ProjectKind, string, number] => [k, PROJECT_KIND_LABEL[k], all.filter((r) => r.project.kind === k).length]).filter(
      ([, , n]) => n > 0,
    ),
  ];

  return (
    <>
      {header}
      <Segmented
        label="Filter by type"
        className="mb-5"
        items={filters.map(([key, label, n]) => ({ href: key ? `/projects?kind=${key}` : "/projects", label, count: n, current: key === kind }))}
      />

      {/* Phones: an iOS list, one row per project; the cards are for wider screens. */}
      <div className="md:hidden">
        {live.length ? (
          <Group header="Active">
            {live.map((row) => <PhoneProjectRow key={row.project.id} row={row} today={today} fields={fields} />)}
          </Group>
        ) : (
          <EmptyState compact title="Nothing running here." />
        )}
        {closed.length > 0 && (
          <Group header="Delivered and archived">
            {closed.map((row) => <PhoneProjectRow key={row.project.id} row={row} today={today} fields={fields} />)}
          </Group>
        )}
      </div>

      {live.length ? (
        <ul className="grid grid-cols-1 gap-4 max-md:hidden sm:grid-cols-2 xl:grid-cols-3">
          {live.map((row) => (
            <ProjectCard key={row.project.id} row={row} today={today} fields={fields} />
          ))}
        </ul>
      ) : (
        <EmptyState compact title="Nothing running here." />
      )}

      {closed.length > 0 && (
        <Collapsible summary="Done and archived" count={closed.length} className="mt-10 max-md:hidden">
          <ul className="mt-2 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {closed.map((row) => (
              <ProjectCard key={row.project.id} row={row} today={today} fields={fields} />
            ))}
          </ul>
        </Collapsible>
      )}
    </>
  );
}

/** A project as a phone list row: a progress ring, its name, stage and what's due. */
function PhoneProjectRow({ row, today, fields }: { row: ProjectRow; today: string; fields: CustomField[] }) {
  const { project, stage, client, health } = row;
  const due = daysToDeadline(project, today);
  const late = (due !== null && due < 0) || health.overdue > 0;
  const when =
    due === null
      ? (PROJECT_STATUS_LABEL[project.status as ProjectStatus] ?? "")
      : due < 0
        ? `${-due}d late`
        : due === 0
          ? "Due today"
          : `Due ${formatDay(project.deadline)}`;
  return (
    <Row
      href={`/projects/${project.id}`}
      leading={<ProgressRing value={health.progress} late={late} />}
      label={
        <span className="inline-flex items-center gap-2">
          <Assignee id={project.assigneeId} size={20} />
          <span className="font-medium">{project.name}</span>
        </span>
      }
      sub={
        [client?.name, stage?.name, ...fields.filter((f) => f.inList).map((f) => { const v = showCustomValue(f, project.custom[f.id]); return v ? `${f.label}: ${v}` : null; })].filter(Boolean).join(" · ") ||
        PROJECT_KIND_LABEL[project.kind as ProjectKind]
      }
      detail={
        <span className={`text-[14px] ${late ? "font-medium text-late" : due !== null && due <= 7 ? "text-due" : ""}`}>
          {health.overdue > 0 && (due === null || due >= 0) ? `${health.overdue} overdue` : when}
        </span>
      }
    />
  );
}

/** Progress as a small ring with the percentage inside. */
function ProgressRing({ value, late }: { value: number; late: boolean }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative flex size-10 shrink-0 items-center justify-center" aria-hidden>
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" strokeWidth="3.5" className="stroke-sunken" />
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (c * Math.min(value, 100)) / 100}
          className={late ? "stroke-late" : value >= 100 ? "stroke-good" : "stroke-primary"}
        />
      </svg>
      <span className="num text-[10.5px] font-semibold">{value}%</span>
    </span>
  );
}

// Overdue work first, then the nearest deadline.
function urgency({ project, health }: ProjectRow, today: string) {
  if (health.overdue) return -1000 - health.overdue;
  return daysToDeadline(project, today) ?? Number.POSITIVE_INFINITY;
}

function ProjectCard({ row, today, fields }: { row: ProjectRow; today: string; fields: CustomField[] }) {
  const { project, stage, stages, health, client } = row;
  // Delivered work and maintenance are never late: the deadline shows as history.
  const due = daysToDeadline(project, today);
  const overBudget = project.budget ? health.spent > project.budget : false;
  const stageIndex = stage ? stages.findIndex((s) => s.id === stage.id) : -1;

  return (
    <li className="group relative flex flex-col rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-primary/40">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Assignee id={project.assigneeId} size={20} />
            <Link href={`/projects/${project.id}`} className="block truncate font-display text-[17px] font-semibold after:absolute after:inset-0 after:content-[''] group-hover:text-primary">
              {project.name}
            </Link>
          </div>
          <p className="truncate text-[13px] text-muted">
            {PROJECT_KIND_LABEL[project.kind as ProjectKind] ?? project.kind}
            {client && (
              <>
                {" · For "}
                <Link href={`/clients/${client.id}`} className="relative z-10 hover:text-primary hover:underline">{client.name}</Link>
              </>
            )}
          </p>
          <CustomFieldChips fields={fields} values={project.custom} className="mt-1.5" />
        </div>
        <StatusBadge status={project.status as ProjectStatus} />
      </div>

      <p className="mb-1.5 flex items-center justify-between gap-2 text-[13px]">
        <span className="truncate">
          {stage ? (
            <>
              <span className="font-medium">{stage.name}</span>
              <span className="text-faint"> · stage {stageIndex + 1} of {stages.length}</span>
            </>
          ) : (
            <span className="text-faint">No stages</span>
          )}
        </span>
        <span className="num shrink-0 font-semibold">{health.progress}%</span>
      </p>
      <ProgressMeter value={health.progress} max={100} label={`${project.name}: progress`} tone={health.progress === 100 ? "good" : "primary"} />

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px]">
        <div>
          <dt className="sr-only">Deadline</dt>
          <dd className="num">
            {due === null ? (
              <span className="text-faint">{project.deadline ? `Deadline was ${formatDay(project.deadline)}` : "No deadline"}</span>
            ) : due < 0 ? (
              <span className="font-semibold text-late">{-due} {due === -1 ? "day" : "days"} late</span>
            ) : (
              <span className={due <= 7 ? "font-medium text-due" : "text-muted"}>Due {formatDay(project.deadline)}</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="sr-only">Tasks</dt>
          <dd>
            {health.overdue > 0 ? (
              <span className="inline-flex items-center gap-1 font-semibold text-late">
                <AlertTriangle size={13} aria-hidden /> {health.overdue} overdue
              </span>
            ) : (
              <span className="text-muted">{health.openTasks} open {health.openTasks === 1 ? "task" : "tasks"}</span>
            )}
          </dd>
        </div>
        {(health.mrr > 0 || health.revenue + health.clientPaid > 0) && (
          <div>
            <dt className="sr-only">Income</dt>
            <dd className="num text-muted">
              {health.mrr > 0 ? (
                <>
                  <span className="font-semibold text-good">{formatMoney(health.mrr, project.currency)}</span> MRR
                </>
              ) : (
                <>{formatMoney(health.revenue + health.clientPaid, project.currency)} earned</>
              )}
            </dd>
          </div>
        )}
        {(project.budget || health.spent > 0) && (
          <div>
            <dt className="sr-only">Spend</dt>
            <dd className={`num ${overBudget ? "font-semibold text-late" : "text-muted"}`}>
              {formatMoney(health.spent, project.currency)}
              {project.budget ? ` of ${formatMoney(project.budget, project.currency)}` : " spent"}
            </dd>
          </div>
        )}
        {health.minutes > 0 && (
          <div>
            <dt className="sr-only">Time</dt>
            <dd className="num inline-flex items-center gap-1 text-muted">
              <Clock size={12} aria-hidden /> {formatDuration(health.minutes)}
              {project.estimateHours ? ` of ${project.estimateHours}h` : ""}
            </dd>
          </div>
        )}
      </dl>

      {(project.repoUrl || project.prodUrl) && (
        <div className="relative z-10 mt-2 -mb-1 flex justify-end">
          {project.repoUrl && (
            <a href={project.repoUrl} target="_blank" rel="noreferrer" className="icon-btn size-9" aria-label={`Repository for ${project.name}`} title="Repository">
              <GitBranch size={15} aria-hidden />
            </a>
          )}
          {project.prodUrl && (
            <a href={project.prodUrl} target="_blank" rel="noreferrer" className="icon-btn size-9" aria-label={`Live site for ${project.name}`} title="Live site">
              <ExternalLink size={15} aria-hidden />
            </a>
          )}
        </div>
      )}
    </li>
  );
}
