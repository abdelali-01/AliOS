import { Suspense, cache, type ReactNode } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { requirePlatformAdmin } from "@/lib/auth";
import { adminKpis, needsAttention, weekStart, type AttentionItem } from "@/lib/admin-insights";
import { reviewQueue } from "@/lib/admin-growth";
import { listCheckouts } from "@/lib/checkout";
import { feedbackSummary } from "@/lib/feedback";
import { extendTrialAction } from "@/app/actions/admin";
import { formatMoney } from "@/lib/format";
import { Section } from "@/components/ui/section";
import { KpiStrip, type Kpi } from "@/components/ui/kpi";
import { BarChart } from "@/components/ui/bar-chart";
import { EmptyState } from "@/components/ui/empty-state";
import { Banner } from "@/components/ui/banner";
import { BlockSkeleton, StatSkeleton, TableSkeleton } from "@/components/ui/skeletons";
import { Page } from "@/components/ui/page";
import { AdminActionButton } from "./action-button";
import { CheckoutDecision } from "./checkout-decision";
import { InviteButton } from "./invite-button";
import { AdminPage, StandingPill, day } from "./parts";
import { t } from "@/lib/i18n";

// The console's home (2026-12-07): what's waiting on the founder, with the
// action right on the row, and four numbers. Everything else lives in a hub
// (lib/nav.ts ADMIN_HUBS); usage and the other KPIs are in Growth › Insights.
//
// Every /admin page renders nothing, its title and header included, until the
// admin check passes. Anything outside it would be prerendered and sent to
// whoever asks (the layout's guard only hides it on screen). The fallback is
// a shape, with no words or numbers in it.
export default function AdminOverviewPage() {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <StatSkeleton count={4} />
          <div className="mt-10">
            <TableSkeleton rows={5} columns={3} />
          </div>
        </Page>
      }
    >
      <Overview />
    </Suspense>
  );
}

const dzd = (n: number) => formatMoney(n, "DZD");
/** Three parts read the KPIs: one query per request (same `now`, same result). */
const kpisAt = cache(adminKpis);

/**
 * Runs one part's queries. A failure shows in that part only, so one bad query
 * can't take the whole overview down again (it did on 2026-12-07).
 */
async function loaded<T>(part: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (e) {
    console.error(`[admin overview] ${part} failed`, e);
    return null;
  }
}

function Failed() {
  return <Banner tone="due">{t("admin.overview.failed")}</Banner>;
}

async function Overview() {
  const { user } = await requirePlatformAdmin();
  // Request time: this part only renders after the admin check, per request.
  const now = new Date();
  return (
    <AdminPage title={t("admin.overview.title")} description={t("admin.overview.description", { email: user.email })} action={<InviteButton primary />}>
      <form role="search" action="/admin/users" className="mb-8 flex max-w-xl items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">{t("admin.overview.find")}</span>
          <Search size={15} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <input name="q" type="search" placeholder={t("admin.overview.findPlaceholder")} className="input pl-9" />
        </label>
        <button type="submit" className="btn">
          {t("admin.overview.findSubmit")}
        </button>
      </form>

      <Suspense fallback={<StatSkeleton count={4} />}>
        <Numbers now={now} />
      </Suspense>

      <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Section id="todo" title={t("admin.overview.todo")} description={t("admin.overview.todoHint")}>
          <Suspense fallback={<TableSkeleton rows={4} columns={3} />}>
            <Todo now={now} />
          </Suspense>
        </Section>
        <Section id="signups" title={t("admin.charts.signups")} description={t("admin.charts.signupsHint")}>
          <Suspense fallback={<BlockSkeleton />}>
            <Signups now={now} />
          </Suspense>
          <p className="mt-4 text-[13px] text-muted">
            <Link href="/admin/funnel" className="link">
              {t("admin.overview.insightsHint")}
            </Link>
          </p>
        </Section>
      </div>
    </AdminPage>
  );
}

/** The four numbers that matter day to day, each linking to its rows. */
async function Numbers({ now }: { now: Date }) {
  const k = await loaded("numbers", () => kpisAt(now));
  if (!k) return <Failed />;
  const kpis: Kpi[] = [
    { label: t("admin.kpi.mrr"), value: dzd(k.mrr), sub: t("admin.kpi.mrrSub", { n: k.paying }), definition: t("admin.kpi.mrrDef"), href: "/admin/subscriptions?show=paid" },
    {
      label: t("admin.kpi.trials"),
      value: k.activeTrials,
      sub: k.trialsEndingSoon ? t("admin.kpi.trialsSoon", { n: k.trialsEndingSoon }) : t("admin.kpi.trialsNoneSoon"),
      tone: k.trialsEndingSoon ? "due" : undefined,
      definition: t("admin.kpi.trialsDef"),
      href: "/admin/subscriptions?show=trial",
    },
    {
      label: t("admin.kpi.atRisk"),
      value: k.atRisk,
      sub: t("admin.kpi.atRiskSub", { n: k.locked }),
      tone: k.atRisk ? "late" : undefined,
      definition: t("admin.kpi.atRiskDef"),
      href: "/admin/subscriptions?show=grace",
    },
    {
      label: t("admin.kpi.signups"),
      value: k.signupsThisWeek,
      sub: t("admin.kpi.signupsSub", { n: k.signupsLastWeek, total: k.users }),
      trend: k.signupsWeekly,
      definition: t("admin.kpi.signupsDef"),
      href: "/admin/users",
    },
  ];
  return <KpiStrip kpis={kpis} definitionsLabel={t("admin.kpi.definitions")} />;
}

const RECEIPTS_SHOWN = 5;

/** What's waiting on the founder, each with its action on the row. */
async function Todo({ now }: { now: Date }) {
  const [receipts, people, queue, k, fb] = await Promise.all([
    loaded("receipts", () => listCheckouts("submitted")),
    loaded("attention", () => needsAttention(now)),
    loaded("queue", () => reviewQueue()),
    loaded("waitlist", () => kpisAt(now)),
    loaded("feedback", () => feedbackSummary(now, 7)),
  ]);
  if (!receipts && !people && !queue && !k) return <Failed />;
  const notJoined = k ? Math.max(0, k.waitlist - k.waitlistJoined) : 0;
  const flagged = queue?.flaggedReferrals ?? 0;
  const feedback = fb?.total ?? 0;
  if (!receipts?.length && !people?.length && !notJoined && !flagged && !feedback) {
    return (
      <div className="sheet px-4">
        <EmptyState compact title={t("admin.overview.nothing")} />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {(!receipts || !people || !queue || !k) && <Failed />}
      {receipts && receipts.length > 0 && (
        <TodoGroup
          title={t("admin.overview.receipts")}
          action={
            <Link href="/admin/payments" className="link text-[13px]">
              {receipts.length > RECEIPTS_SHOWN ? t("admin.overview.morePayments", { n: receipts.length - RECEIPTS_SHOWN }) : t("admin.overview.seePayments")}
            </Link>
          }
        >
          {receipts.slice(0, RECEIPTS_SHOWN).map(({ c, email, name }) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <Link href={`/admin/users/${c.userId}#subscription`} className="block truncate font-medium hover:text-primary">
                  {name || email}
                </Link>
                <p className="truncate text-[12.5px] text-muted">
                  <span dir="ltr" className="num">
                    {c.ref}
                  </span>{" "}
                  · <span className="num">{dzd(c.amount)}</span> · {day(c.submittedAt ?? c.createdAt)}
                </p>
              </div>
              <CheckoutDecision c={c} who={name || email} />
            </li>
          ))}
        </TodoGroup>
      )}

      {people && people.length > 0 && (
        <TodoGroup title={t("admin.overview.people")} hint={t("admin.overview.peopleHint")}>
          {people.map((a) => (
            <li key={a.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <Link href={`/admin/users/${a.userId}#subscription`} className="block truncate font-medium hover:text-primary">
                  {a.name}
                </Link>
                <p className="truncate text-[12.5px] text-muted">{a.email}</p>
              </div>
              <StandingPill standing={a.standing} />
              {a.at && <span className="num shrink-0 text-[12.5px] text-muted">{day(a.at)}</span>}
              <PersonAction a={a} />
            </li>
          ))}
        </TodoGroup>
      )}

      {(notJoined > 0 || flagged > 0 || feedback > 0) && (
        <ul className="sheet divide-y divide-line overflow-hidden">
          {notJoined > 0 && (
            <li className="flex flex-wrap items-center gap-3 px-4 py-3">
              <p className="min-w-0 flex-1">{t("admin.overview.waitlist", { n: notJoined })}</p>
              <Link href="/admin/waitlist?joined=no" className="btn btn-sm">
                {t("admin.overview.openWaitlist")}
              </Link>
            </li>
          )}
          {flagged > 0 && (
            <li className="flex flex-wrap items-center gap-3 px-4 py-3">
              <p className="min-w-0 flex-1">{t("admin.overview.flagged", { n: flagged })}</p>
              <Link href="/admin/referrals?show=flagged" className="btn btn-sm">
                {t("admin.overview.openReferrals")}
              </Link>
            </li>
          )}
          {feedback > 0 && (
            <li className="flex flex-wrap items-center gap-3 px-4 py-3">
              <p className="min-w-0 flex-1">{feedback === 1 ? t("admin.overview.feedbackOne") : t("admin.overview.feedback", { n: feedback })}</p>
              <Link href="/admin/feedback" className="btn btn-sm">
                {feedback === 1 ? t("admin.overview.openFeedbackOne") : t("admin.overview.openFeedback")}
              </Link>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function TodoGroup({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
        {action}
      </div>
      {hint && <p className="mb-2 text-[12.5px] text-muted">{hint}</p>}
      <ul className="sheet divide-y divide-line overflow-hidden">{children}</ul>
    </div>
  );
}

/** A trial gets "Extend trial" right here; anything else opens the person, where the payment actions are. */
function PersonAction({ a }: { a: AttentionItem }) {
  if ((a.standing === "trial" || a.standing === "trial_ended") && a.workspaceId) {
    return (
      <AdminActionButton
        label={t("admin.trial.extend")}
        title={t("admin.trial.extendTitle", { name: a.email })}
        description={t("admin.trial.extendHint", { date: a.at ? day(a.at) : "—" })}
        action={extendTrialAction}
        fields={{ workspaceId: a.workspaceId }}
        submit={t("admin.trial.extend")}
        successText={t("admin.trial.extended")}
      >
        <div className="space-y-1.5">
          <label className="label" htmlFor={`trial-days-${a.userId}`}>
            {t("admin.trial.days")}
          </label>
          <input id={`trial-days-${a.userId}`} name="days" type="number" required min={1} max={365} step={1} defaultValue={7} inputMode="numeric" className="input w-32" />
        </div>
      </AdminActionButton>
    );
  }
  return (
    <Link href={`/admin/users/${a.userId}#subscription`} className="btn btn-sm">
      {t("admin.overview.open")}
    </Link>
  );
}

async function Signups({ now }: { now: Date }) {
  const k = await loaded("signups", () => kpisAt(now));
  if (!k) return <Failed />;
  const weeks = k.signupsWeekly.map((value, i) => {
    const start = new Date(weekStart(now).getTime() - (k.signupsWeekly.length - 1 - i) * 7 * 86_400_000);
    return { label: day(start).replace(/ \d{4}$/, ""), value };
  });
  return <BarChart data={weeks} label={t("admin.charts.signups")} />;
}
