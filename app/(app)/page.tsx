import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { CalendarRange, FolderPlus, Flame, Lightbulb, Target, Timer, UserPlus, Zap } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { canSeePrices, withoutPrices } from "@/lib/prices";
import { getHome, getRecentActivity, listDeals } from "@/lib/data";
import { getMoneySnapshot } from "@/lib/data-money";
import { getContentHome } from "@/lib/data-content";
import { activeWorkTypes, getFocusSummary, getSessions, totalsByDay } from "@/lib/data-focus";
import { formatDuration } from "@/lib/data-time";
import { listRenewals } from "@/lib/vault";
import { needsYou } from "@/lib/home";
import { addDays, formatTime, relativeDay, TIME_ZONE, todayISO, weekStartOf, formatLongDate } from "@/lib/dates";
import { budgetValue } from "@/lib/format";
import { stageLabel, stageWeight } from "@/lib/stages";
import { getPipeline } from "@/lib/pipeline";
import { ActiveJobs, ActivityFeed, FirstStep, FocusWeek, KpiTile, NeedsYouList, Tile, TodayGlance, type CalmAction } from "@/components/home-tiles";
import { t } from "@/lib/i18n";
import { ProgressMeter } from "@/components/progress-meter";
import { Pill } from "@/components/ui/pill";
import { PlatformTags } from "@/components/content/bits";
import { Page } from "@/components/ui/page";
import { listProjects, projectsDueBy } from "@/lib/data-projects";
import { daysToDeadline, LIVE_STATUSES, type ProjectStatus } from "@/lib/projects";
import { contextLabel } from "@/lib/work-context";
import { taskHref } from "@/lib/routes";
import { PageHeader } from "@/components/ui/section";
import { EmptyState } from "@/components/ui/empty-state";
import { Collapsible } from "@/components/ui/collapsible";
import { BuddyGreet } from "@/components/buddy/buddy-spot";
import { redirect } from "next/navigation";
import { getUserSettings } from "@/lib/user-settings";
import { onboardedAt } from "@/lib/data-onboarding";
import { needsWelcome } from "@/lib/onboarding";
import { SetupCardSection, setupShown } from "@/components/onboarding/setup-card-section";

export const metadata = { title: t("common.home") };

export default function HomePage() {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Home />
    </Suspense>
  );
}

function greeting(now: Date, name: string) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: TIME_ZONE }).format(now));
  if (hour < 5) return t("home.greeting.late", { name });
  if (hour < 12) return t("home.greeting.morning", { name });
  if (hour < 18) return t("home.greeting.afternoon", { name });
  return t("home.greeting.evening", { name });
}

async function Home() {
  const { user, scope } = await requireWorkspace();
  // A new account sets up first (P8.1); "Set up later" lets them through. Only Home redirects,
  // so links opened mid-setup (the plan page) still work.
  const { onboarding } = await getUserSettings(user.id);
  if (needsWelcome(await onboardedAt(user.id), onboarding)) redirect("/welcome");
  const withSetup = setupShown(onboarding);
  const now = new Date();
  const today = todayISO(now);
  const weekFrom = weekStartOf(today);
  // Members don't see prices (lib/prices.ts): no budgets, pipeline value or project money on Home.
  const prices = canSeePrices(scope.role);
  const [home, money, content, focus, weekSessions, renewals, activity, types, leads, projectsDue, projectRows, stages] = await Promise.all([
    getHome(scope, today).then((h) => (prices ? h : { ...h, pipeline: h.pipeline.map((p) => ({ ...p, weighted: {} })) })),
    getMoneySnapshot(scope, today),
    getContentHome(scope, today),
    getFocusSummary(scope, now),
    getSessions(scope, weekFrom, addDays(weekFrom, 6), now),
    listRenewals(scope, addDays(today, 14)),
    getRecentActivity(scope, 6),
    activeWorkTypes(scope),
    // The pipeline's leads; outbound prospects are on their own board (P4.5).
    listDeals(scope, "inbound").then((rows) => rows.map((d) => withoutPrices(d, scope.role))),
    projectsDueBy(scope, addDays(today, 3)),
    listProjects(scope, today, now).then((rows) =>
      prices ? rows : rows.map((r) => ({ ...r, project: withoutPrices(r.project, scope.role), health: { ...r.health, spent: 0, revenue: 0, clientPaid: 0, mrr: 0 } })),
    ),
    getPipeline(scope),
  ]);
  const liveProjects = projectRows
    .filter((r) => LIVE_STATUSES.includes(r.project.status as ProjectStatus))
    .sort((a, b) => b.health.overdue - a.health.overdue || (a.project.deadline ?? "9999").localeCompare(b.project.deadline ?? "9999"));
  // The leads most worth chasing: budget weighted by how likely each stage is to close.
  const hotLeads = leads
    .map((d) => ({ d, value: budgetValue(d.budgetMin, d.budgetMax) * stageWeight(stages, d.stage) }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 3);

  const firstName = user.name.split(" ")[0];
  const dateLine = formatLongDate(now);

  // What needs attention, from everywhere.
  const needs = needsYou({
    today,
    tasks: home.openTasks,
    followUps: home.followUps,
    invoices: money.overdue,
    deadlines: home.deadlines,
    retainers: money.retainersDue,
    renewals,
    projects: projectsDue,
  });

  // When nothing needs you: the next dated thing past the window, and what to do with the calm.
  const horizon = addDays(today, 3);
  const ahead =
    [
      ...home.deadlines.map((d) => ({ title: d.title, date: d.deadline, href: `/leads/${d.id}` })),
      ...liveProjects.map(({ project }) => ({ title: project.name, date: project.deadline, href: `/projects/${project.id}` })),
    ]
      .filter((x): x is { title: string; date: string; href: string } => !!x.date && x.date > horizon)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((x) => {
        const when = relativeDay(x.date, today);
        return { title: x.title, href: x.href, when: when.startsWith("in ") ? t("home.needs.dueIn", { when }) : t("home.needs.dueOn", { when }) };
      })[0] ?? null;
  const best = hotLeads[0];
  const calm: CalmAction[] = [
    best
      ? { icon: Target, title: t("home.calm.pushBest"), sub: best.d.title, href: `/leads/${best.d.id}` }
      : { icon: Target, title: t("home.calm.findLead"), sub: t("home.calm.openPipeline"), href: "/pipeline" },
    {
      icon: Timer,
      title: t("home.calm.focus"),
      sub: focus.deepToday >= focus.goal ? t("home.calm.goalMet") : t("home.calm.left", { time: formatDuration(Math.max(0, focus.goal - focus.deepToday)) }),
      href: "/focus",
    },
    { icon: CalendarRange, title: t("home.calm.plan"), sub: t("home.calm.planSub"), href: "/plan" },
  ];

  // Today.
  const next = home.todaysMeetings.find(({ meeting }) => meeting.startsAt.getTime() + meeting.durationMin * 60_000 > now.getTime());

  // Counts only: Home never shows money, so it can be opened in front of anyone. Amounts live on /money.
  const leadCount = home.pipeline.reduce((n, s) => n + s.count, 0);
  const lateProjects = liveProjects.filter(({ project, health }) => health.overdue > 0 || (daysToDeadline(project, today) ?? 0) < 0).length;
  const dueFollowUps = home.followUps.filter((f) => f.reason === "due").length;
  const lateFollowUps = home.followUps.filter((f) => f.reason === "due" && f.deal.nextFollowUpAt && f.deal.nextFollowUpAt < today).length;
  const feed = activity.map((a) => (a.kind === "payment" ? { ...a, body: t("home.activity.payment") } : a));

  // A workspace that has never had anything (docs/ux-rules.md §6): tiles show a first step, not zeros.
  // "Clear" (has data, nothing due) keeps its calm states; only "fresh" gets the first-step cards.
  const fresh = leads.length === 0 && projectRows.length === 0 && home.openTasks.length + home.doneToday.length === 0 && feed.length === 0;
  const dash = t("home.kpi.emptyValue");

  // This week's hours, per job.
  const hours = new Map<string, number>();
  for (const x of weekSessions) if (x.projectId) hours.set(x.projectId, (hours.get(x.projectId) ?? 0) + x.minutes);

  // Focus this week.
  const byDay = totalsByDay(weekSessions);
  const byType: Record<string, number> = {};
  for (const t of byDay.values()) for (const [k, v] of Object.entries(t.byType)) byType[k] = (byType[k] ?? 0) + v;

  // Content: one quiet footer line instead of two.
  const contentNote = [
    content.streak > 1 ? t("home.content.streak", { n: content.streak }) : content.streak === 1 ? t("home.content.streakOne") : t("home.content.noPost"),
    content.toEdit > 1 ? t("home.content.toEdit", { n: content.toEdit }) : content.toEdit === 1 ? t("home.content.toEditOne") : null,
  ]
    .filter(Boolean)
    .join(" · ")
    .concat(".");

  // Deep work is left to its number below, so the line only says what isn't shown elsewhere up top.
  const summary = fresh
    ? [<span key="fresh">{t("home.summary.fresh")}</span>]
    : [
        home.followUps.length ? (
          <Link key="f" href="/today#followups" className="hover:text-primary">
            {home.followUps.length === 1 ? t("home.summary.waitingOne") : t("home.summary.waiting", { n: home.followUps.length })}
          </Link>
        ) : (
          <span key="f">{t("home.summary.nobodyWaiting")}</span>
        ),
        next ? (
          <Link key="m" href="/today#schedule" className="hover:text-primary">
            {t("home.summary.meeting", { title: next.meeting.title, time: formatTime(next.meeting.startsAt) })}
          </Link>
        ) : (
          <span key="m">{t("home.summary.noMeetings")}</span>
        ),
      ];

  return (
    <Page width="full">
      {/* On phones it reads like an agenda: what needs you first, then the numbers, then the work. */}
      {/* While setup is still to do, wide screens give it a column of its own on the right; narrower ones a row under the greeting. */}
      <div
        className={`mx-auto flex max-w-[1440px] flex-col ${
          withSetup ? "min-[1320px]:grid min-[1320px]:max-w-[1560px] min-[1320px]:grid-cols-[minmax(0,1fr)_340px] min-[1320px]:gap-x-8 min-[1320px]:[&>*]:col-start-1" : ""
        }`}
      >
        <BuddyGreet spot="home-header" />
        <div data-buddy-card="home-header">
        <PageHeader
          variant="detail"
          eyebrow={<span className="font-medium">{dateLine}</span>}
          title={greeting(now, firstName)}
          shortTitle={t("common.home")}
          description={
            <span className="flex flex-wrap gap-x-2 text-[14px]">
              {summary.map((part, i) => (
                <span key={i} className="flex gap-2">
                  {i > 0 && <span aria-hidden>·</span>}
                  {part}
                </span>
              ))}
            </span>
          }
        />
        </div>

        {/* First-run setup still to do (P8.1): real steps, ticked by real data, until done or hidden. */}
        {withSetup && (
          <aside
            aria-label={t("home.setupLabel")}
            className="max-sm:order-1 min-[1320px]:sticky min-[1320px]:top-[calc(var(--topbar-h,56px)+16px)] min-[1320px]:!col-start-2 min-[1320px]:row-[1/span_8] min-[1320px]:self-start min-[1320px]:pt-2"
          >
            <Suspense>
              <SetupCardSection />
            </Suspense>
          </aside>
        )}

        {/* Three bands, read top to bottom: the numbers, what to act on, what's in progress. */}
        <Band id="numbers" label={t("home.bands.numbers")} className="max-sm:order-2">
          <div data-tour="home-glance" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiTile
              href="/today#followups"
              label={t("home.kpi.followUps")}
              value={fresh ? <span className="text-faint">{dash}</span> : dueFollowUps}
              sub={
                fresh ? (
                  <span className="text-primary">{t("home.kpi.freshFollowUps")}</span>
                ) : lateFollowUps ? (
                  <Pill tone="late">{t("home.kpi.late", { n: lateFollowUps })}</Pill>
                ) : (
                  <span className="text-muted">{dueFollowUps ? t("home.kpi.allOnTime") : t("home.kpi.nobodyToChase")}</span>
                )
              }
            />
            <KpiTile
              href={fresh ? "/projects?new=1" : "/projects"}
              label={t("home.kpi.projects")}
              value={fresh ? <span className="text-faint">{dash}</span> : liveProjects.length}
              sub={
                fresh ? (
                  <span className="text-primary">{t("home.kpi.freshProjects")}</span>
                ) : lateProjects ? (
                  <Pill tone="late">{t("home.kpi.behind", { n: lateProjects })}</Pill>
                ) : (
                  <span className="text-muted">{t("home.kpi.onTrack")}</span>
                )
              }
            />
            <KpiTile
              href={fresh ? "/leads/new" : "/pipeline"}
              label={t("home.kpi.leads")}
              value={fresh ? <span className="text-faint">{dash}</span> : leadCount}
              sub={
                // Late invoices are only a count here; each one is listed under Needs you now.
                fresh ? (
                  <span className="text-primary">{t("home.kpi.freshLeads")}</span>
                ) : money.overdue.length ? (
                  <Pill tone="late">{money.overdue.length === 1 ? t("home.kpi.invoicesOne") : t("home.kpi.invoices", { n: money.overdue.length })}</Pill>
                ) : (
                  <span className="text-muted">{hotLeads.length ? t("home.kpi.best", { title: hotLeads[0].d.title }) : t("home.kpi.addNextLead")}</span>
                )
              }
            />
            <KpiTile
              href="/focus"
              label={t("home.kpi.deep")}
              value={
                <>
                  {formatDuration(focus.deepToday)} <span className="text-[14px] font-normal text-muted">{t("home.kpi.ofGoal", { goal: formatDuration(focus.goal) })}</span>
                </>
              }
              sub={
                fresh && focus.deepToday === 0 ? (
                  <span className="text-primary">{t("home.kpi.freshDeep")}</span>
                ) : (
                <span className="flex items-center gap-2">
                  <ProgressMeter value={focus.deepToday} max={focus.goal} label={t("home.kpi.deepMeter")} tone={focus.deepToday >= focus.goal ? "good" : "primary"} className="flex-1" />
                  {focus.streak > 0 && (
                    <span className="flex shrink-0 items-center gap-0.5 font-medium text-due">
                      <Flame size={13} aria-hidden /> {focus.streak}
                      <span className="sr-only">{t("home.kpi.streak")}</span>
                    </span>
                  )}
                </span>
                )
              }
            />
          </div>
        </Band>

        <Band id="act" label={t("home.bands.act")} className="max-sm:order-1">
          <div className="grid grid-cols-12 gap-4">
            <Tile id="needs" tour="home-needs" title={t("home.tiles.needs")} count={needs.length} href="/today" hrefLabel={t("home.tiles.today")} className="col-span-12 lg:col-span-7">
              {fresh && !needs.length ? (
                <FirstStep
                  scene="leads"
                  title={t("home.first.needsTitle")}
                  body={withSetup ? t("home.first.needsSetup") : t("home.first.needsBody")}
                  primary={{ label: t("home.first.quickLead"), icon: Zap, palette: "lead" }}
                  secondary={{ label: t("home.first.fullLead"), icon: UserPlus, href: "/leads/new" }}
                />
              ) : (
                <NeedsYouList items={needs} max={6} ahead={ahead} actions={calm} />
              )}
            </Tile>
            <Tile id="today" title={t("home.tiles.today")} href="/today" hrefLabel={t("home.tiles.open")} className="col-span-12 lg:col-span-5">
              {fresh && !next ? (
                <FirstStep scene="tasks" title={t("home.first.todayTitle")} body={t("home.first.todayBody")} primary={{ label: t("home.first.addTask"), palette: "task" }} />
              ) : (
              <TodayGlance
                next={next ? { time: next.meeting.startsAt, title: next.meeting.title, dealTitle: next.dealTitle, dealId: next.dealId, link: next.meeting.link } : null}
                open={home.openTasks.length}
                done={home.doneToday.length}
                upNext={home.openTasks
                  .filter(({ task }) => !task.dueDate || task.dueDate >= today)
                  .slice(0, 4)
                  .map(({ task, dealTitle, projectName }) => ({
                    id: task.id,
                    title: task.title,
                    context: contextLabel({ dealTitle, projectName }),
                    href: taskHref(task),
                    assigneeId: task.assigneeId,
                  }))}
              />
              )}
            </Tile>
          </div>
        </Band>

        {/* lg: Projects 7 + Pipeline 5, then Focus 5 + Content 7, so the wide tiles alternate. */}
        <Band id="progress" label={t("home.bands.progress")} className="max-sm:order-3">
          <div className="grid grid-cols-12 gap-4">
            <Tile id="projects" title={t("home.tiles.projects")} count={liveProjects.length} href="/projects" hrefLabel={t("home.tiles.allProjects")} className="col-span-12 lg:col-span-7">
              {fresh ? (
                <FirstStep
                  layout="row"
                  scene="documents"
                  title={t("home.first.projectsTitle")}
                  body={t("home.first.projectsBody")}
                  primary={{ label: t("home.first.newProject"), icon: FolderPlus, href: "/projects?new=1" }}
                />
              ) : (
                <ActiveJobs rows={liveProjects.slice(0, 5)} today={today} hours={hours} />
              )}
            </Tile>

            <Tile id="pipeline" title={t("home.tiles.pipeline")} count={leadCount} href="/pipeline" hrefLabel={t("home.tiles.board")} className="col-span-12 lg:col-span-5">
              {leadCount === 0 ? (
                <FirstStep
                  layout="row"
                  scene="leads"
                  title={t("home.first.pipelineTitle")}
                  body={t("home.first.pipelineBody")}
                  primary={{ label: t("home.first.addLead"), icon: Zap, palette: "lead" }}
                />
              ) : (
                <PipelineLine stages={home.pipeline} />
              )}
              {hotLeads.length > 0 && (
                <div className="mt-auto pt-4">
                  <p className="mb-1 text-[13px] font-medium text-muted">{t("home.tiles.hottest")}</p>
                  <ul className="divide-y divide-line">
                    {hotLeads.map(({ d }) => (
                      <li key={d.id}>
                        <Link href={`/leads/${d.id}`} className="flex min-h-10 items-center gap-3 py-1.5 hover:text-primary">
                          <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{d.title}</span>
                          <span className="shrink-0 text-[12px] text-muted">{stageLabel(stages, d.stage)}</span>
                          {d.nextFollowUpAt && (
                            <span className={`num w-24 shrink-0 text-right text-[12px] ${d.nextFollowUpAt < today ? "font-medium text-late" : "text-muted"}`}>{relativeDay(d.nextFollowUpAt, today)}</span>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Tile>

            <Tile id="focus" title={t("home.tiles.focus")} href="/focus" hrefLabel={t("home.tiles.focusLink")} className="col-span-12 lg:col-span-5">
              {fresh && weekSessions.length === 0 ? (
                <FirstStep
                  scene="meetings"
                  title={t("home.first.focusTitle")}
                  body={t("home.first.focusBody", { goal: formatDuration(focus.goal) })}
                  primary={{ label: t("home.first.startFocus"), icon: Timer, palette: "focus" }}
                />
              ) : (
                <FocusWeek start={weekFrom} today={today} byDay={byDay} goal={focus.goal} types={types.map((w) => ({ id: w.id, name: w.name, color: w.color }))} byType={byType} />
              )}
            </Tile>

            <Tile id="content" title={t("home.tiles.content")} href="/content" hrefLabel={t("home.tiles.studio")} className="col-span-12 lg:col-span-7">
              {fresh && content.upcoming.length === 0 && content.toFilm.length === 0 ? (
                <FirstStep
                  scene="generic"
                  title={t("home.first.contentTitle")}
                  body={t("home.first.contentBody")}
                  primary={{ label: t("home.first.captureIdea"), icon: Lightbulb, palette: "idea" }}
                  secondary={{ label: t("home.first.browseIdeas"), href: "/content?view=ideas" }}
                />
              ) : content.upcoming.length === 0 && content.toFilm.length === 0 ? (
                <EmptyState compact title={t("home.content.none")} action={<Link href="/content?view=ideas" className="btn btn-sm">{t("home.content.pickIdea")}</Link>} />
              ) : (
                <ul className="space-y-1">
                  {[...content.upcoming.map((p) => ({ p, tag: relativeDay(p.scheduledFor!, today), upcoming: true })), ...content.toFilm.map((p) => ({ p, tag: t("home.content.toFilm"), upcoming: false }))]
                    .slice(0, 5)
                    .map(({ p, tag, upcoming }) => (
                      // A piece can be both scheduled and still to film: one row each.
                      <li key={`${upcoming ? "up" : "film"}-${p.id}`}>
                        <Link href={`/content/${p.id}`} className="flex min-h-10 items-center gap-3 py-1 hover:text-primary">
                          <span className={`w-16 shrink-0 text-[12px] ${upcoming ? "font-semibold text-primary" : "text-muted"}`}>{tag}</span>
                          <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{p.title}</span>
                          {upcoming && <PlatformTags platforms={p.platforms} />}
                        </Link>
                      </li>
                    ))}
                </ul>
              )}
              {!fresh && <p className="mt-auto pt-3 text-[12px] text-muted">{contentNote}</p>}
            </Tile>
          </div>
        </Band>

        <Tile id="activity" title={t("home.tiles.activity")} variant="plain" className="border-t border-line pt-6 max-sm:hidden">
          <ActivityFeed items={feed} now={now} fresh={fresh} />
        </Tile>
        {/* Phones: history folds away under the work, one tap to open. */}
        <Collapsible summary={t("home.tiles.activity")} count={feed.length} className="order-4 border-t border-line pt-4 sm:hidden">
          <ActivityFeed items={feed} now={now} fresh={fresh} />
        </Collapsible>
      </div>
    </Page>
  );
}

/** A labelled band of the home page; the label is quiet, the grouping does the work. */
function Band({ id, label, className = "", children }: { id: string; label: string; className?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`band-${id}`} className={`mb-8 max-sm:mb-6 ${className}`}>
      <h2 id={`band-${id}`} className="mb-3 font-sans text-[13px] font-medium tracking-normal text-muted">
        {label}
      </h2>
      {children}
    </section>
  );
}

function PipelineLine({ stages }: { stages: { stage: string; label: string; count: number }[] }) {
  return (
    <ol className="flex overflow-x-auto pt-1 pb-1">
      {stages.map((s, i) => {
        return (
          <li key={s.stage} className="relative flex min-w-20 flex-1 flex-col items-center text-center">
            {i > 0 && <span aria-hidden className={`absolute top-[15px] right-1/2 h-[3px] w-full rounded-full ${s.count || stages[i - 1].count ? "bg-primary/40" : "bg-line-strong"}`} />}
            <span
              className={`num relative z-10 flex size-[33px] items-center justify-center rounded-full border-[3px] text-[13px] font-bold ${
                s.count ? "border-primary bg-primary text-on-primary" : "border-line-strong bg-surface text-faint"
              }`}
            >
              {s.count}
            </span>
            <span className="mt-2 text-[12px] font-medium">{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function HomeSkeleton() {
  return (
    <Page width="full">
      <div aria-hidden className="mx-auto max-w-[1440px] animate-pulse">
        <div className="mb-6 h-24 max-w-md rounded-xl bg-tint" />
        <div className="mb-8 grid grid-cols-2 gap-3 pt-8 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-2xl bg-tint" />)}
        </div>
        <div className="mb-8 grid grid-cols-12 gap-4 pt-8">
          <div className="col-span-12 h-80 rounded-2xl bg-tint lg:col-span-7" />
          <div className="col-span-12 h-80 rounded-2xl bg-tint lg:col-span-5" />
        </div>
        <div className="grid grid-cols-12 gap-4 pt-8">
          <div className="col-span-12 h-72 rounded-2xl bg-tint lg:col-span-7" />
          <div className="col-span-12 h-72 rounded-2xl bg-tint lg:col-span-5" />
        </div>
      </div>
    </Page>
  );
}
