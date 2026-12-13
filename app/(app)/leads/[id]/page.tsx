import { Actor } from "@/components/actor";
import { notFoundOrAccess } from "@/lib/access-gate";
import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ExternalLink, FolderKanban, Mail, MessageCircle, Phone, Trash2 } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { canSeePrices, withoutPrices } from "@/lib/prices";
import { dealFootprint, getDealDetails } from "@/lib/data";
import { getProject } from "@/lib/data-projects";
import { projectForWonLead } from "@/lib/won";
import { formatDateTime, formatDay, formatTime, todayISO } from "@/lib/dates";
import { formatBudget } from "@/lib/format";
import { CURRENCIES, PROJECT_TYPES, SOURCES, isClientStage } from "@/lib/stages";
import { getPipeline } from "@/lib/pipeline";
import { jobTab, projectHref } from "@/lib/routes";
import type { Deal } from "@/lib/db/schema";
import { addNoteForm, deleteDeal } from "@/app/actions/deals";
import { listFollowUps } from "@/lib/ops/follow-ups";
import { FollowedUpButton, FollowUpsCard } from "@/components/follow-ups-card";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { StageRail } from "@/components/stage-rail";
import { isOutboundStage } from "@/lib/stages";
import { TaskForm } from "@/components/task-form";
import { TaskList } from "@/components/task-list";
import { DealDocuments } from "@/components/deal-documents";
import { FilesSection } from "@/components/files/files-section";
import { DocumentsTab } from "@/components/documents-tab";
import { countAttachments, listAttachments } from "@/lib/data-attachments";
import { DealMoney } from "@/components/deal-money";
import { EditableSection, InlineEdit } from "@/components/inline-edit";
import { MeetingsTab } from "@/components/dossier/meetings";
import { googleConfigured, isGoogleConnected } from "@/lib/google";
import { contentOptions } from "@/lib/data-content";
import { StartTimerButton } from "@/components/timer-widget";
import { DecisionsTab } from "@/components/dossier/decisions";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PageHeader, Section } from "@/components/ui/section";
import { Page } from "@/components/ui/page";
import { DetailSkeleton } from "@/components/ui/skeletons";
import { ContactBar } from "@/components/clients/contact-chips";

export default function DealPage({ params, searchParams }: PageProps<"/leads/[id]">) {
  return (
    <Page>
      <Suspense fallback={<DetailSkeleton />}>
        <DealView params={params} searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

// A lead is about winning it: the brief, what to do next, the proposal and the client's files, and what was said.
// Money only shows when something was already billed; delivery (time, tech, logins) is the project's.
const TABS = ["brief", "tasks", "documents", "notes", "money"] as const;
type Tab = (typeof TABS)[number];
/** Older links, from before the tabs were merged. */
const OLD_TABS: Record<string, Tab> = { overview: "brief", meetings: "notes", decisions: "notes" };

async function DealView({ params, searchParams }: PageProps<"/leads/[id]">) {
  const { scope } = await requireWorkspace();
  const [{ id }, { tab: rawTab, view }] = await Promise.all([params, searchParams]);
  const details = await getDealDetails(scope, id);
  // In another team workspace: switch or ask to join (PQA.9).
  if (!details) return notFoundOrAccess(scope.userId, "lead", id);

  // Members don't see prices: the lead's budget is blanked for them (lib/prices.ts).
  const deal = withoutPrices(details.deal, scope.role);
  const prices = canSeePrices(scope.role);
  // A won lead is its project: one page. Won leads from before always had one made get it now.
  const projectId = deal.projectId ?? (isClientStage(deal.stage) ? (await projectForWonLead(scope, deal.id))?.id : undefined);
  if (projectId && view !== "lead") {
    redirect(projectHref(projectId, jobTab(typeof rawTab === "string" ? rawTab : undefined)));
  }
  const hasJob = !!projectId;
  const [project, footprint, fileCount, follow] = await Promise.all([
    projectId ? getProject(scope, projectId) : undefined,
    dealFootprint(scope, deal.id),
    countAttachments(scope, { kind: "deal", id: deal.id }),
    listFollowUps(scope, deal.id),
  ]);
  const lead = { id: deal.id, title: deal.title, stage: deal.stage };
  const ownTasks = details.tasks.filter((t) => t.dealId === deal.id).length;
  const goes = listOf([
    count(footprint.invoices, "invoice"),
    count(footprint.payments, "payment"),
    count(footprint.documents, "document"),
    count(fileCount, "file"),
    count(details.meetings.length, "meeting"),
    count(ownTasks, "task"),
  ]);
  const at = new Date();
  const now = at.getTime();
  const today = todayISO(at);
  const billed = footprint.invoices + footprint.payments > 0;
  const visible = TABS.filter((t) => t !== "money" || (billed && prices));
  const asked = OLD_TABS[String(rawTab)] ?? rawTab;
  const tab: Tab = !hasJob && visible.includes(asked as Tab) ? (asked as Tab) : "brief";
  const openTasks = details.tasks.filter((t) => !t.done);
  const labels: Record<Tab, string> = {
    brief: "Overview",
    tasks: "Tasks",
    documents: "Documents",
    notes: "Notes",
    money: "Money",
  };
  const counts: Partial<Record<Tab, number>> = {
    notes: details.meetings.length + details.decisions.length,
    tasks: openTasks.length,
    documents: footprint.documents + fileCount,
  };
  return (
    <>

      <PageHeader
        variant="detail"
        // Outbound (P4.5): a prospect until it reaches the pipeline, and its origin stays shown after.
        eyebrow={project ? "Lead · won" : isOutboundStage(deal.stage) ? "Prospect · outbound" : deal.origin === "outbound" ? "Lead · from outbound" : "Lead"}
        title={deal.title}
        action={
          <>
            {!hasJob && (
              <>
                <StartTimerButton dealId={deal.id} dealTitle={deal.title} />
                <FollowedUpButton lead={lead} due={follow.open[0] && follow.open[0].dueOn <= today ? follow.open[0] : null} />
              </>
            )}
            <ConfirmDialog
              trigger={<Trash2 size={16} aria-hidden />}
              triggerLabel="Delete lead"
              triggerClassName="icon-btn hover:!bg-late-soft hover:!text-late"
              title={`Delete “${deal.title}”?`}
              confirmLabel="Delete lead"
              action={deleteDeal}
              fields={{ id: deal.id }}
            >
              {goes ? `This also deletes its ${goes}.` : "Nothing else is attached to it yet."} Time and expenses stay, unlinked
              {project ? `, and the project “${project.name}” stays` : ""}. This can&apos;t be undone.
            </ConfirmDialog>
          </>
        }
      >
        <ContactLine
          deal={deal}
          followUp={!hasJob ? <FollowedUpButton tile lead={lead} due={follow.open[0] && follow.open[0].dueOn <= today ? follow.open[0] : null} /> : null}
        />
        {project && (
          <Link href={`/projects/${project.id}`} className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] hover:border-primary/40 hover:text-primary">
            <FolderKanban size={14} aria-hidden /> Project: <span className="font-medium">{project.name}</span>
          </Link>
        )}
        <Facts deal={deal} content={await contentOptions(scope)} hasJob={hasJob} prices={prices} />
      </PageHeader>

      {project && (
        <p className="mb-6 rounded-xl bg-tint px-4 py-3 text-[13.5px] text-muted">
          This is the lead the project started from: how it was found and what was quoted. Tasks, time, money and documents are on{" "}
          <Link href={projectHref(project.id)} className="font-medium text-primary hover:underline">{project.name}</Link>.
        </p>
      )}

      {/* Once won, the project's own stages take over; the lead's line is done. */}
      {!project && (
        <section aria-label="Stage" className="mb-8 border-y border-line py-5">
          <StageRail dealId={deal.id} dealTitle={deal.title} stage={deal.stage} origin={deal.origin === "outbound" ? "outbound" : "inbound"} stages={await getPipeline(scope)} />
        </section>
      )}

      <div className={`grid grid-cols-1 gap-10 ${hasJob ? "" : "lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]"}`}>
        <div className="min-w-0">
          {!hasJob && (
          <nav aria-label="Lead sections" className="tabs mb-7">
            {visible.map((t) => (
              <Link
                key={t}
                href={t === "brief" ? `/leads/${deal.id}` : `/leads/${deal.id}?tab=${t}`}
                aria-current={t === tab ? "page" : undefined}
                scroll={false}
                className="tab"
              >
                {labels[t]}
                {counts[t] ? <span className="num ml-1.5 rounded-full bg-tint px-1.5 text-[12px] text-muted">{counts[t]}</span> : null}
              </Link>
            ))}
          </nav>
          )}

          {tab === "brief" && <Brief deal={deal} />}
          {tab === "documents" && (
            <DocumentsTab
              written={<DealDocuments deal={deal} scope={scope} />}
              files={<FilesSection target={{ kind: "deal", id: deal.id }} files={await listAttachments(scope, { kind: "deal", id: deal.id })} />}
            />
          )}
          {tab === "money" && prices && <DealMoney deal={deal} scope={scope} today={today} />}
          {tab === "notes" && (
            <div className="space-y-10">
              <MeetingsTab dealId={deal.id} meetings={details.meetings} google={{ connected: await isGoogleConnected(scope), available: googleConfigured(), returnTo: `/leads/${deal.id}?tab=notes`, clientEmail: deal.email }} />
              <DecisionsTab dealId={deal.id} decisions={details.decisions} today={today} />
            </div>
          )}
          {tab === "tasks" && (
            <Section title="Tasks" description="Open tasks first. Pin one to see it on Today.">
              <TaskForm dealId={deal.id} />
              <TaskList tasks={details.tasks} today={today} showDeal={false} empty="No tasks for this lead yet." />
            </Section>
          )}
        </div>

        {!hasJob && (
        <aside className="space-y-8 lg:sticky lg:top-[calc(var(--topbar-h)+24px)] lg:self-start">
          <NextUp details={details} today={today} now={now} follow={follow} />
          <Activity details={details} />
        </aside>
        )}
      </div>
    </>
  );
}

function ContactLine({ deal, followUp }: { deal: Deal; followUp?: ReactNode }) {
  const wa = deal.whatsapp?.replace(/[^\d]/g, "");
  const who = [deal.contactName, deal.company].filter(Boolean).join(", ");
  const chip = "inline-flex min-h-9 max-md:hidden items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[13px] font-medium text-ink transition-colors hover:border-primary hover:text-primary";
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {who && <span className="mr-1 text-[15px] text-muted">{who}</span>}
      {deal.email && (
        <a href={`mailto:${deal.email}`} className={chip}>
          <Mail size={14} aria-hidden /> Email
        </a>
      )}
      {wa && (
        <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className={chip}>
          <MessageCircle size={14} aria-hidden /> WhatsApp
        </a>
      )}
      {deal.phone && (
        <a href={`tel:${deal.phone}`} className={chip}>
          <Phone size={14} aria-hidden /> Call
        </a>
      )}
      <ContactBar email={deal.email} phone={deal.phone} whatsapp={deal.whatsapp}>
        {followUp}
      </ContactBar>
    </div>
  );
}

function Facts({ deal, content, hasJob, prices }: { deal: Deal; content: { id: string; title: string; status: string }[]; hasJob: boolean; prices: boolean }) {
  const cameFrom = content.find((c) => c.id === deal.contentPieceId);
  const priorityLabel = { low: "Low", medium: "Normal", high: "High" }[deal.priority] ?? deal.priority;
  return (
    <div className="-mx-2.5 mt-5 flex flex-wrap gap-x-2 gap-y-1 max-md:mx-0 max-md:grid max-md:grid-cols-2 max-md:gap-0 max-md:rounded-[14px] max-md:bg-surface max-md:p-1.5">
      {prices && (
      <InlineEdit dealId={deal.id} label={hasJob ? "Quoted" : "Budget"} value={formatBudget(deal.budgetMin, deal.budgetMax, deal.currency)} empty="Add budget" width="w-80">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <div>
            <label htmlFor="f-bmin" className="label">From</label>
            <input id="f-bmin" name="budgetMin" inputMode="decimal" defaultValue={deal.budgetMin ?? ""} className="input num" />
          </div>
          <div>
            <label htmlFor="f-bmax" className="label">To</label>
            <input id="f-bmax" name="budgetMax" inputMode="decimal" defaultValue={deal.budgetMax ?? ""} className="input num" />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor="f-cur" className="label">Currency</label>
            <select id="f-cur" name="currency" defaultValue={deal.currency} className="input">
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
        </div>
      </InlineEdit>
      )}
      {/* A job has its deadline on the project. Follow-ups are planned in their own card. */}
      {!hasJob && (
        <>
      <InlineEdit dealId={deal.id} label="Deadline" value={deal.deadline ? formatDay(deal.deadline) : ""} empty="Set date">
        <label htmlFor="f-deadline" className="label">Deadline</label>
        <input id="f-deadline" name="deadline" type="date" defaultValue={deal.deadline ?? ""} className="input" />
      </InlineEdit>
        </>
      )}
      <InlineEdit dealId={deal.id} label="Source" value={deal.source ?? ""} empty="Add source">
        <label htmlFor="f-source" className="label">Source</label>
        <select id="f-source" name="source" defaultValue={deal.source ?? ""} className="input">
          <option value="">Unknown</option>
          {SOURCES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <label htmlFor="f-sdetail" className="label mt-3">Details</label>
        <input id="f-sdetail" name="sourceDetail" defaultValue={deal.sourceDetail ?? ""} placeholder="Which reel, who referred them…" className="input" />
      </InlineEdit>
      <InlineEdit dealId={deal.id} label="Came from" value={cameFrom?.title ?? ""} empty="Pick a post" width="w-80">
        <label htmlFor="f-content" className="label">Which post brought this lead?</label>
        <select id="f-content" name="contentPieceId" defaultValue={deal.contentPieceId ?? ""} className="input">
          <option value="">None or unknown</option>
          {content.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
              {c.status !== "published" ? " (not published)" : ""}
            </option>
          ))}
        </select>
        <p className="hint">Counts toward that post&apos;s leads and revenue in Content → Stats.</p>
      </InlineEdit>
      <InlineEdit dealId={deal.id} label="Priority" value={priorityLabel}>
        <label htmlFor="f-priority" className="label">Priority</label>
        <select id="f-priority" name="priority" defaultValue={deal.priority} className="input">
          <option value="low">Low</option>
          <option value="medium">Normal</option>
          <option value="high">High</option>
        </select>
      </InlineEdit>
    </div>
  );
}

/** Plain text with "- " lines shown as a list, the same way documents read it. */
function Prose({ text, empty }: { text: string | null; empty: string }) {
  if (!text?.trim()) return <p className="text-muted">{empty}</p>;
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const bullet = /^[-*•]\s+/.test(line);
    const content = line.replace(/^[-*•]\s+/, "");
    const last = blocks[blocks.length - 1];
    if (last && last.list === bullet) last.lines.push(content);
    else blocks.push({ list: bullet, lines: [content] });
  }
  return (
    <div className="max-w-[68ch] space-y-2 text-[15px] leading-relaxed">
      {blocks.map((b, i) =>
        b.list ? (
          <ul key={i} className="space-y-1">
            {b.lines.map((l, j) => (
              <li key={j} className="flex gap-2.5">
                <span aria-hidden className="mt-[0.6em] size-1.5 shrink-0 rounded-full bg-primary" />
                {l}
              </li>
            ))}
          </ul>
        ) : (
          <p key={i}>{b.lines.join(" ")}</p>
        ),
      )}
    </div>
  );
}

function Brief({ deal }: { deal: Deal }) {
  const contact: [string, string | null][] = [
    ["Name", deal.contactName],
    ["Company", deal.company],
    ["Email", deal.email],
    ["Phone", deal.phone],
    ["WhatsApp", deal.whatsapp],
    ["Country", deal.country],
    ["Documents in", deal.language === "en" ? "English" : "French"],
  ];
  const legal = (
    [
      ["Address", deal.clientAddress],
      ["NIF", deal.clientNif],
      ["NIS", deal.clientNis],
      ["RC", deal.clientRc],
      ["Article d'imposition", deal.clientAi],
    ] satisfies [string, string | null][]
  ).filter((r) => Boolean(r[1]));
  const field = (name: keyof Deal, label: string, type = "text") => (
    <div>
      <label htmlFor={`b-${name}`} className="label">{label}</label>
      <input id={`b-${name}`} name={name} type={type} defaultValue={(deal[name] as string | null) ?? ""} className="input" />
    </div>
  );

  return (
    <div className="space-y-10">
      <EditableSection
        id="idea"
        dealId={deal.id}
        title="The idea"
        view={<Prose text={deal.idea} empty="What do they want, in a sentence or two? Click Edit to add it." />}
        form={
          <>
            <label htmlFor="b-idea" className="sr-only">The idea</label>
            <textarea id="b-idea" name="idea" rows={3} defaultValue={deal.idea ?? ""} className="input" />
          </>
        }
      />
      <EditableSection
        id="requirements"
        dealId={deal.id}
        title="Requirements"
        view={<Prose text={deal.description} empty="Pages, features, integrations, references. Lines starting with “-” become bullet points in documents." />}
        form={
          <>
            <label htmlFor="b-desc" className="sr-only">Requirements</label>
            <textarea id="b-desc" name="description" rows={8} defaultValue={deal.description ?? ""} className="input" />
          </>
        }
      />
      <EditableSection
        id="contact"
        dealId={deal.id}
        title="Contact"
        view={
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {contact.map(([k, v]) => (
              <div key={k}>
                <dt className="text-[13px] text-muted">{k}</dt>
                <dd className={v ? "font-medium" : "text-faint"}>{v || "Not set"}</dd>
              </div>
            ))}
          </dl>
        }
        form={
          <div className="grid gap-4 sm:grid-cols-2">
            {field("contactName", "Name")}
            {field("company", "Company")}
            {field("email", "Email", "email")}
            {field("phone", "Phone", "tel")}
            {field("whatsapp", "WhatsApp", "tel")}
            {field("country", "Country")}
            <div>
              <label htmlFor="b-language" className="label">Documents in</label>
              <select id="b-language" name="language" defaultValue={deal.language} className="input">
                <option value="fr">French</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>
        }
      />
      <EditableSection
        id="client-legal"
        dealId={deal.id}
        title="Client legal details"
        view={
          legal.length ? (
            <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
              {legal.map(([k, v]) => (
                <div key={k} className={k === "Address" ? "sm:col-span-2" : undefined}>
                  <dt className="text-[13px] text-muted">{k}</dt>
                  <dd className="num font-medium whitespace-pre-line">{v}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-[13px] text-faint">
              Address and registration numbers for contracts and invoices to a business. Leave empty for a private client.
            </p>
          )
        }
        form={
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="b-clientAddress" className="label">Address</label>
              <textarea id="b-clientAddress" name="clientAddress" rows={2} defaultValue={deal.clientAddress ?? ""} className="input" />
            </div>
            {field("clientNif", "NIF")}
            {field("clientNis", "NIS")}
            {field("clientRc", "RC")}
            {field("clientAi", "Article d'imposition")}
          </div>
        }
      />
      <EditableSection
        id="project"
        dealId={deal.id}
        title="Lead"
        view={
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            <div>
              <dt className="text-[13px] text-muted">Name</dt>
              <dd className="font-medium">{deal.title}</dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted">Type</dt>
              <dd className={deal.projectType ? "font-medium" : "text-faint"}>{deal.projectType || "Not set"}</dd>
            </div>
            {deal.lostReason && (
              <div className="sm:col-span-2">
                <dt className="text-[13px] text-muted">Lost because</dt>
                <dd className="font-medium">{deal.lostReason}</dd>
              </div>
            )}
          </dl>
        }
        form={
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="b-title" className="label">Lead name</label>
              <input id="b-title" name="title" required defaultValue={deal.title} className="input" />
            </div>
            <div>
              <label htmlFor="b-type" className="label">Type</label>
              <select id="b-type" name="projectType" defaultValue={deal.projectType ?? ""} className="input">
                <option value="">Not set</option>
                {PROJECT_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </div>
          </div>
        }
      />
    </div>
  );
}

type Details = NonNullable<Awaited<ReturnType<typeof getDealDetails>>>;

function NextUp({ details, today, now, follow }: { details: Details; today: string; now: number; follow: Awaited<ReturnType<typeof listFollowUps>> }) {
  const { deal } = details;
  const nextMeeting = [...details.meetings].filter((m) => m.startsAt.getTime() >= now - 3_600_000).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  const open = details.tasks.filter((t) => !t.done).slice(0, 3);

  return (
    <section aria-labelledby="next-h">
      <h2 id="next-h" className="heading mb-3">Next up</h2>
      <ul className="space-y-2">
        <li>
          <FollowUpsCard
            lead={{ id: deal.id, title: deal.title, stage: deal.stage }}
            open={follow.open.map(({ id, dueOn, channel, plan }) => ({ id, dueOn, channel, plan }))}
            done={follow.done.map(({ id, doneAt, channel, outcome, feedback }) => ({ id, doneAt: doneAt!, channel, outcome, feedback }))}
            today={today}
            lastContactAt={deal.lastContactAt}
          />
        </li>
        {nextMeeting && (
          <li className="rounded-xl bg-tint p-3.5">
            <p className="text-[13px] text-muted">Next meeting</p>
            <p className="font-semibold">{nextMeeting.title}</p>
            <p className="num text-[13px] text-muted">
              {todayISO(nextMeeting.startsAt) === today ? `Today at ${formatTime(nextMeeting.startsAt)}` : formatDateTime(nextMeeting.startsAt)}
            </p>
            {nextMeeting.link && (
              <a href={nextMeeting.link} target="_blank" rel="noreferrer" className="link mt-1 inline-flex items-center gap-1 text-[13px]">
                Join <ExternalLink size={12} aria-hidden />
              </a>
            )}
          </li>
        )}
      </ul>
      {open.length > 0 && (
        <div className="mt-4">
          <p className="mb-1 text-[13px] text-muted">Open tasks</p>
          <ul className="space-y-1.5">
            {open.map((t) => (
              <li key={t.id} className="flex items-baseline gap-2">
                <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                <span className="min-w-0 flex-1">{t.title}</span>
                {t.dueDate && <span className={`num shrink-0 text-[12.5px] ${t.dueDate < today ? "text-late" : "text-muted"}`}>{formatDay(t.dueDate)}</span>}
              </li>
            ))}
          </ul>
          <Link href={`/leads/${deal.id}?tab=tasks`} scroll={false} className="link mt-2 inline-block text-[13px]">All tasks</Link>
        </div>
      )}
    </section>
  );
}

const KIND_LABEL: Record<string, string> = {
  stage: "Stage",
  followup: "Follow-up",
  note: "Note",
  meeting: "Meeting",
  decision: "Decision",
  document: "Document",
  file: "File",
  invoice: "Invoice",
  payment: "Payment",
  created: "Created",
  retainer: "Retainer",
};

function Activity({ details }: { details: Details }) {
  const { deal, activities } = details;
  return (
    <section aria-labelledby="activity-h">
      <h2 id="activity-h" className="heading mb-3">Activity</h2>
      <ActionForm action={addNoteForm} resetOnSuccess successText="Note added" className="mb-5">
        <input type="hidden" name="id" value={deal.id} />
        <label htmlFor="note" className="sr-only">Add a note</label>
        <div className="rounded-xl border border-line-strong bg-surface focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/20">
          <textarea id="note" name="body" rows={2} required placeholder="Add a note: a call, a message, a detail…" className="block w-full resize-none bg-transparent px-3 pt-2.5 text-ink outline-none placeholder:text-faint" />
          <div className="flex justify-end p-1.5">
            <SubmitButton className="btn btn-primary btn-sm" pendingText="Adding…">Add note</SubmitButton>
          </div>
        </div>
      </ActionForm>
      <ol className="relative ml-1.5 border-l-2 border-line">
        {activities.slice(0, 25).map((a) => (
          <li key={a.id} className="relative pb-4 pl-5 last:pb-0">
            <span
              aria-hidden
              className={`absolute top-1.5 -left-[6px] size-2.5 rounded-full border-2 border-paper ${
                a.kind === "stage" ? "bg-primary" : a.kind === "payment" ? "bg-good" : a.kind === "followup" ? "bg-due" : "bg-line-strong"
              }`}
            />
            <p className="text-[12.5px] text-faint">
              <Actor name={a.actorName} /> · {KIND_LABEL[a.kind] ?? a.kind}, <span className="num">{formatDateTime(a.createdAt)}</span>
            </p>
            <p className="whitespace-pre-line">{a.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const count = (n: number, one: string) => (n ? `${n} ${n === 1 ? one : `${one}s`}` : null);

/** "3 invoices, 2 payments and 1 task". */
function listOf(parts: (string | null)[]) {
  const items = parts.filter((p): p is string => !!p);
  return items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : (items[0] ?? "");
}
