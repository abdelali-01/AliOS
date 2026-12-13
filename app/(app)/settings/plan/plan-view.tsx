import Link from "next/link";
import { redirect } from "next/navigation";
import { selfHosted } from "@/lib/edition";
import { Check, ChevronDown, ChevronRight, Minus, Sparkles, Users } from "lucide-react";
import { Banner } from "@/components/ui/banner";
import { isLockedOut, SEAT_ENDED_DAYS, standingInfo } from "@/lib/standing";
import { requireWorkspace } from "@/lib/auth";
import { planOf, planState, subscriptionLimits, workspacesBilledTo } from "@/lib/subscriptions";
import { billingMode, blockersByPlan, describeOverage, MAX_SEATS, usageNow } from "@/lib/billing";
import { isUpgrade, limitsFor, PLANS, plansFor, priceFor, type Period, type Plan, type PlanId } from "@/lib/plans";
import { canSeeMoney } from "@/lib/team";
import { formatBytes } from "@/lib/files";
import { formatMoney } from "@/lib/format";
import { formatFullDay } from "@/lib/dates";
import { Section } from "@/components/ui/section";
import { Segmented } from "@/components/ui/segmented";
import { Pill } from "@/components/ui/pill";
import { ProgressMeter } from "@/components/progress-meter";
import { ChangePlanButton } from "@/components/billing/change-plan-button";
import { SeatStepper } from "@/components/billing/seat-stepper";
import { CreateTeamButton } from "@/components/billing/create-team-dialog";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { redeemPromoAction } from "@/app/actions/billing";
import { waitingPromoFor } from "@/lib/promo";
import { OpenCheckout } from "@/components/billing/open-checkout";
import { t } from "@/lib/i18n";
import { checkoutAmount } from "@/lib/checkout";
import { founderOpen, founderWindow, type FounderWindow } from "@/lib/founder";
import { landingIntent } from "@/lib/signup-perks";

// Plan and billing (P5), in tabs since 2026-12-06 so the page isn't one long
// scroll. Overview: where the workspace stands, what it uses, a promo code.
// Plans: the plans it can take, priced yearly first (2 months free), then side
// by side, then questions. Plans belong to people (migration 0033): the page
// names whose plan this workspace runs on and what else it covers. Only that
// person changes it: Solo or Pro from Personal, Team (and its seats) from their
// team. Changing asks first (ChangePlanButton). Billing history is its own tab.

export type PlanTab = "overview" | "plans";

const dzd = (n: number) => formatMoney(n, "DZD");
const day = (d: Date) => formatFullDay(d.toISOString().slice(0, 10));

export async function PlanView({ tab, searchParams }: { tab: PlanTab; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ scope, workspace }, sp] = await Promise.all([requireWorkspace(), searchParams]);
  // Self-hosted servers sell nothing: no plan, referral or commission pages (lib/edition.ts).
  if (selfHosted()) redirect("/settings");
  const kind = workspace.kind === "team" ? "team" : "personal";
  const [{ sub: own, terms: sub, coveredBy, payer }, used, billed, founder, intent] = await Promise.all([planState(scope), usageNow(scope), workspacesBilledTo(scope.userId), founderWindow(), landingIntent(scope.userId)]);
  const yours = !!payer?.isYou;
  // A Team plan includes one team: the one billed to you, if you have it.
  const ownTeam = billed.find((w) => w.kind === "team") ?? null;
  // Opens on the period the workspace pays by, so its own plan reads as "yours" (and "Renew" once ended: PQA.F14).
  // A trial opens on the period picked on the landing before signing up (launch B1), if there was one.
  const firstPeriod: Period | null = sub.status === "trialing" && intent.period ? intent.period : null;
  const period: Period = sp.period === "month" ? "month" : sp.period === "year" ? "year" : (firstPeriod ?? (sub.period === "month" && sub.status !== "trialing" ? "month" : "year"));
  const blockers = await blockersByPlan(scope, kind, own.seats);
  const current = planOf(sub);
  const limits = subscriptionLimits(sub);
  const workspaceName = kind === "personal" ? t("workspaces.personal") : workspace.name;
  // Your Team plan covers Personal: Team and its seats are changed from the team, not here.
  const teamFromPersonal = yours && kind === "personal" && current === "team" && !coveredBy;
  // Request time: the page is dynamic below requireWorkspace().
  const now = new Date();
  const info = standingInfo(sub, now);
  const locked = isLockedOut(sub, now);
  const trial = sub.status === "trialing";
  // Only the person the workspace is billed to changes its plan.
  const canManage = yours && !coveredBy && !teamFromPersonal;
  const mode = billingMode();
  // The paid period is over (grace or locked): the current plan can be renewed as it is (PQA.F14).
  const ended = !trial && !!sub.currentPeriodEnd && sub.currentPeriodEnd < now;
  // What the plan costs is the owners' and admins' business, like the rest of money (PQA, Ali 2026-11-26).
  const showPrices = yours || canSeeMoney(scope.role);

  const status = trial
    ? info.standing === "trial" && info.daysLeft !== null
      ? info.daysLeft > 1
        ? t("plan.trialLeft", { n: info.daysLeft })
        : t("plan.trialLastDay")
      : t("plan.trialOver")
    : sub.currentPeriodEnd
      ? sub.currentPeriodEnd < now
        ? t("plan.ended", { date: day(sub.currentPeriodEnd) })
        : t("plan.renews", { date: day(sub.currentPeriodEnd) })
      : null;
  // A code typed in earlier, waiting to take its percent off the next payment (2026-12-06).
  const waiting = yours && !coveredBy ? await waitingPromoFor(scope.userId) : null;
  // The offer this workspace pays under (P7.9), in a few words.
  const offerLine = [
    own.customPrice !== null && (!own.customPricePlan || own.customPricePlan === current) ? t("admin.offers.describe.price", { n: own.customPrice }) : null,
    own.discountPct && (!own.discountUntil || own.discountUntil > now) ? (own.discountUntil ? t("admin.workspaces.discountUntil", { n: own.discountPct, date: day(own.discountUntil) }) : t("admin.offers.describe.percent", { n: own.discountPct })) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const statusTone = info.standing === "paid" ? "good" : info.daysLeft !== null && info.daysLeft > 3 ? "neutral" : info.daysLeft !== null && info.daysLeft > 0 ? "due" : "late";

  return (
    <div className="space-y-10">
      {/* Locked (P5.8): this page and the export are what's left open. */}
      {locked && (
        <Banner
          role="status"
          tone="late"
          title={t("standing.locked", { workspace: workspaceName })}
          action={
            <Link href="/settings/data" className="btn btn-ghost btn-sm">
              {t("plan.exportData")}
            </Link>
          }
        >
          {yours ? t("plan.lockedBody") : t("plan.lockedBodyPayer", { name: payer?.name ?? "" })}
        </Banner>
      )}

      {/* A payment started and not finished (P5.4): what's left to do, first. */}
      {yours && mode === "live" && <OpenCheckout payerId={scope.userId} />}

      {/* The founder price (launch B2): locked for a founder, offered while the window is open. */}
      {showPrices && !coveredBy && kind === "personal" && (own.founderAt || founderOpen(founder, now)) && (
        <Banner role="status" tone="good" title={own.founderAt ? t("plan.founder.lockedTitle") : t("plan.founder.openTitle", { date: day(founder.endsAt) })}>
          {own.founderAt ? t("plan.founder.lockedBody") : t("plan.founder.openBody", { solo: dzd(founder.prices.solo ?? PLANS.solo.price.month), pro: dzd(founder.prices.pro ?? PLANS.pro.price.month) })}
        </Banner>
      )}

      {tab === "overview" && (
        <>
      {/* Where you are: the plan, its state, and what it uses. */}
      <section aria-labelledby="your-plan" className="sheet p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[13px] text-muted">{coveredBy ? t("plan.currentFor", { workspace: workspaceName }) : yours ? t("plan.yourPlan") : t("plan.payerPlan", { name: payer?.name ?? "" })}</p>
            <h2 id="your-plan" className="font-display text-[26px] leading-tight font-semibold">
              {coveredBy ? t("plan.includedWith", { team: coveredBy.name }) : PLANS[current].name}
              {trial && <span className="ml-2 align-middle text-[14px] font-medium text-muted">{t("plan.trialWord")}</span>}
            </h2>
            {showPrices && !coveredBy && !trial && sub.currentPeriodEnd && <p className="num mt-0.5 text-[13.5px] text-muted">{t("plan.billed", { price: dzd(priceFor(current, sub.period === "year" ? "year" : "month", sub.seats)), period: t(sub.period === "year" ? "plan.perYearShort" : "plan.perMonthShort") })}</p>}
          </div>
          {status && <Pill tone={statusTone}>{status}</Pill>}
        </div>
        {trial && <p className="mt-3 text-[13.5px] text-muted">{t("plan.trialExplain", { plan: PLANS[current].name })}</p>}
        {coveredBy && <p className="mt-3 text-[13.5px] text-muted">{t("plan.coveredExplain", { team: coveredBy.name })}</p>}
        {/* What this one plan pays for: Personal, and the team on Team. */}
        {yours && !coveredBy && billed.length > 0 && (
          <p className="mt-3 flex flex-wrap items-center gap-1.5 text-[13.5px] text-muted">
            {t("plan.covers")}
            {billed.map((w) => (
              <Pill key={w.id} tone="neutral">
                {w.kind === "personal" ? t("workspaces.personal") : w.name}
              </Pill>
            ))}
          </p>
        )}
        <ul className="mt-5 grid gap-4 sm:grid-cols-2">
          <Meter label={t("plan.openProjects")} hint={t("plan.openProjectsHint")} used={used.openProjects} limit={limits.projects} show={(n) => String(n)} />
          <Meter label={t("plan.storage")} hint={coveredBy || kind === "team" ? t("plan.poolHint") : undefined} used={used.storage} limit={limits.storage} show={formatBytes} />
          {kind === "team" && <Meter label={t("plan.seats")} hint={t("plan.seatsHint")} used={used.seats} limit={limits.seats} show={(n) => String(n)} />}
        </ul>
      </section>

      {/* A promo code (P7.9): owners and admins, once per workspace. */}
      {yours && !coveredBy && (
        <Section id="promo" title={t("billing.promo.title")} description={t("billing.promo.hint")}>
          {offerLine && <p className="mb-3 text-[13.5px] font-medium text-good">{t("billing.promo.current", { offer: offerLine })}</p>}
          {waiting && (
            <Banner role="status" tone="good" className="mb-3">
              {waiting.pct > 0 ? t("billing.promo.waitingBanner", { code: waiting.code, pct: waiting.pct }) : t("billing.promo.saved", { code: waiting.code })}
            </Banner>
          )}
          <ActionForm action={redeemPromoAction} resetOnSuccess className="flex max-w-md flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1 space-y-1.5">
              <span className="label">{t("billing.promo.label")}</span>
              <input name="code" required maxLength={32} autoComplete="off" className="input uppercase" />
            </label>
            <SubmitButton className="btn" pendingText={t("billing.promo.applying")}>
              {t("billing.promo.apply")}
            </SubmitButton>
          </ActionForm>
        </Section>
      )}

      {/* Plans and prices are on their own tab. */}
      {showPrices && !coveredBy && (
        <Link href="/settings/plan/plans" className="sheet flex items-center gap-3 p-4 hover:bg-tint/60">
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{t("plan.tabs.seePlans")}</span>
            <span className="block text-[13.5px] text-muted">{t("plan.tabs.seePlansHint")}</span>
          </span>
          <ChevronRight size={18} aria-hidden className="shrink-0 text-faint" />
        </Link>
      )}
        </>
      )}

      {tab === "plans" && (
        <>
      {/* Members: no plans, no prices; the owner or an admin handles it. */}
      {!showPrices ? (
        <Banner>{t("plan.membersNoPrices")}</Banner>
      ) : teamFromPersonal && ownTeam ? (
        <Section id="plans" title={t("plan.plansTitle")}>
          <Banner
            action={
              <Link href={`/go?ws=${ownTeam.id}&to=/settings/plan/plans`} className="btn btn-ghost btn-sm">
                {t("plan.openTeamPlan", { team: ownTeam.name })}
              </Link>
            }
          >
            {t("plan.teamCoversPersonal", { team: ownTeam.name })}
          </Banner>
        </Section>
      ) : coveredBy ? (
        <Section id="plans" title={t("plan.plansTitle")}>
          <Banner
            action={
              <Link href={`/go?ws=${coveredBy.id}&to=/settings/plan/plans`} className="btn btn-ghost btn-sm">
                {t("plan.openTeamPlan", { team: coveredBy.name })}
              </Link>
            }
          >
            {t("plan.coveredPlans", { team: coveredBy.name, n: SEAT_ENDED_DAYS })}
          </Banner>
        </Section>
      ) : (
      <Section
        id="plans"
        title={t("plan.plansTitle")}
        description={t("plan.plansHint")}
        action={
          <Segmented
            label={t("plan.periodLabel")}
            items={[
              { href: "/settings/plan/plans?period=month", label: t("plan.monthly"), current: period === "month" },
              { href: "/settings/plan/plans?period=year", label: t("plan.yearly"), current: period === "year", icon: <span className="rounded-full bg-good-soft px-1.5 text-[11px] font-semibold text-good">{t("plan.twoFree")}</span> },
            ]}
          />
        }
      >
        {!yours && <Banner className="mb-4">{t("billing.payerOnly", { name: payer?.name ?? "" })}</Banner>}
        {canManage && mode === "off" && <Banner className="mb-4">{t("billing.paySoon")}</Banner>}
        <ul className={`grid gap-4 ${kind === "personal" ? "sm:grid-cols-3" : "sm:grid-cols-1"}`}>
          {plansFor(kind).map((id) => (
            <PlanCard
              key={id}
              plan={PLANS[id]}
              period={period}
              seats={Math.max(sub.seats, used.seats)}
              current={id === current}
              trial={trial}
              popular={intent.plan ? false : id === "pro"}
              picked={trial && intent.plan === id}
              due={showPrices && !PLANS[id].perSeat ? { month: checkoutAmount(id, "month", 1, own, now, founder), year: checkoutAmount(id, "year", 1, own, now, founder) } : null}
              action={
                // Team is bought per seat (P5.10): the stepper is its button.
                id === "team" && canManage && mode !== "off" ? (
                  <SeatStepper
                    period={period}
                    pricePerSeat={PLANS.team.price}
                    min={Math.max(PLANS.team.minSeats, used.seats)}
                    inUse={used.seats}
                    current={sub.seats}
                    currentPeriod={sub.period === "year" ? "year" : "month"}
                    trial={trial}
                    max={MAX_SEATS}
                    renewDate={day(new Date(now.getTime() + (period === "year" ? 365 : 30) * 86_400_000))}
                    perSeat={{ projects: String(PLANS.team.projects), storage: formatBytes(PLANS.team.storage) }}
                    ended={ended}
                    live={mode === "live"}
                  />
                ) : canManage && mode !== "off" && (id !== current || trial || ended) ? (
                  <ChangePlanButton
                    plan={id}
                    planName={PLANS[id].name}
                    period={period}
                    price={priceLine(id, period, Math.max(sub.seats, used.seats), own, now, founder)}
                    primary={id === current || isUpgrade(current, id)}
                    label={id === current ? t(ended ? "plan.renew" : "plan.keep", { plan: PLANS[id].name }) : isUpgrade(current, id) ? t("billing.upgradeTo", { plan: PLANS[id].name }) : t("plan.switchTo", { plan: PLANS[id].name })}
                    startsLine={trial ? t("billing.confirm.fromTrial", { plan: PLANS[id].name }) : t("billing.confirm.startsToday", { plan: PLANS[id].name, date: day(new Date(now.getTime() + (period === "year" ? 365 : 30) * 86_400_000)) })}
                    blockers={(blockers[id] ?? []).map(describeOverage)}
                    live={mode === "live"}
                  />
                ) : id === current ? (
                  <p className="btn w-full cursor-default border-dashed">{t("plan.yours")}</p>
                ) : null
              }
            />
          ))}
          {kind === "personal" && !ownTeam && <TeamCard />}
        </ul>
      </Section>
      )}

      {showPrices && (
        <Section id="compare" title={t("plan.compareTitle")}>
          <Compare ids={plansFor(kind)} current={current} team={kind === "team"} />
        </Section>
      )}

      <Section id="faq" title={t("plan.faqTitle")}>
        {/* Folded (2026-12-06): questions first, an answer on demand. */}
        <div className="sheet divide-y divide-line overflow-hidden text-[14px]">
          {(["change", "downgrade", "limits", "trial"] as const).map((k) => (
            <details key={k} className="group px-4">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 font-medium">
                {t(`plan.faq.${k}Q`)}
                <ChevronDown size={16} aria-hidden className="shrink-0 text-faint transition-transform group-open:rotate-180" />
              </summary>
              <p className="pb-4 text-muted">{t(`plan.faq.${k}A`)}</p>
            </details>
          ))}
        </div>
      </Section>
        </>
      )}
    </div>
  );
}

/** "19 000 DA / year", or Team's per-seat total: what the checkout will actually ask, founder price and offers included. */
function priceLine(id: PlanId, period: Period, seats: number, sub: Parameters<typeof checkoutAmount>[3], now: Date, founder: FounderWindow) {
  return t(period === "year" ? "plan.totalYear" : "plan.totalMonth", { price: dzd(checkoutAmount(id, period, seats, sub, now, founder)) });
}

function Meter({ label, hint, used, limit, show }: { label: string; hint?: string; used: number; limit: number; show: (n: number) => string }) {
  const ratio = limit > 0 ? used / limit : 1;
  const tone = ratio >= 1 ? "late" : ratio >= 0.8 ? "due" : "primary";
  return (
    <li>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[14px]">
        <span className="font-medium">{label}</span>
        <span className={`num ${ratio >= 1 ? "font-semibold text-late" : ratio >= 0.8 ? "font-medium text-due" : "text-muted"}`}>{t("plan.of", { used: show(used), limit: show(limit) })}</span>
      </div>
      <ProgressMeter value={Math.min(used, limit)} max={limit} label={label} tone={tone === "late" ? "late" : "primary"} />
      {hint && <p className="mt-1 text-[12.5px] text-faint">{hint}</p>}
    </li>
  );
}

function PlanCard({ plan, period, seats, current, trial, popular, picked = false, due = null, action }: { plan: Plan; period: Period; seats: number; current: boolean; trial: boolean; popular: boolean; picked?: boolean; due?: { month: number; year: number } | null; action: React.ReactNode }) {
  const l = limitsFor(plan.id, seats);
  // What this person pays (founder price, offers), when it's below the list price.
  const year = due && due.year < plan.price.year ? due.year : plan.price.year;
  const month = due && due.month < plan.price.month ? due.month : plan.price.month;
  const lower = year < plan.price.year;
  // Yearly shows what it comes to a month, with the yearly total under it.
  const perMonth = period === "year" ? Math.round(year / 12) : month;
  const listPerMonth = period === "year" ? Math.round(plan.price.year / 12) : plan.price.month;
  const features = [
    plan.perSeat ? t("plan.projectsPerSeat", { n: plan.projects }) : t("plan.projects", { n: plan.projects }),
    plan.perSeat ? t("plan.storagePerSeat", { size: formatBytes(plan.storage) }) : t("plan.storageLimit", { size: formatBytes(plan.storage) }),
    t("plan.unlimited"),
    t("plan.ai"),
  ];
  return (
    <li className={`relative flex flex-col rounded-2xl border bg-surface p-5 ${popular ? "border-primary shadow-[0_8px_24px_-12px_rgb(79_70_229/0.45)]" : "border-line"} ${current || picked ? "ring-2 ring-primary/20" : ""}`}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="font-display text-[19px] font-semibold">{plan.name}</span>
        {current && !picked ? <Pill tone="good">{trial ? t("plan.onTrial") : t("plan.yours")}</Pill> : picked ? <Pill tone="primary" dot={false}>{t("plan.picked")}</Pill> : popular ? <Pill tone="primary" dot={false}>{t("plan.popular")}</Pill> : null}
      </div>
      <p className="text-[13px] text-muted">{t(`plan.tagline.${plan.id}`)}</p>
      <p className="mt-4">
        <span className="num font-display text-[28px] font-semibold">{dzd(perMonth)}</span>
        <span className="text-[13px] text-muted"> {plan.perSeat ? t("plan.perSeatMonth") : t("plan.perMonthShortSlash")}</span>
        {lower && <s className="num ms-2 text-[13px] text-faint">{dzd(listPerMonth)}</s>}
      </p>
      <p className="num text-[12.5px] text-muted">
        {/* Per seat for Team: the stepper below adds it up. */}
        {period === "year" ? t(plan.perSeat ? "plan.billedYearlySeat" : "plan.billedYearly", { price: dzd(year) }) : t("plan.billedMonthly")}
        {plan.perSeat ? ` · ${t("plan.perSeat", { n: plan.minSeats })}` : ""}
      </p>
      <ul className="mt-4 mb-5 flex-1 space-y-2 text-[13.5px]">
        {features.map((f) => (
          <li key={f} className="flex items-start gap-2">
            <Check size={15} aria-hidden className="mt-0.5 shrink-0 text-good" /> {f}
          </li>
        ))}
        <li className="flex items-start gap-2">
          {l.library ? <Check size={15} aria-hidden className="mt-0.5 shrink-0 text-good" /> : <Minus size={15} aria-hidden className="mt-0.5 shrink-0 text-faint" />}
          <span className={l.library ? "" : "text-faint"}>{l.library ? t("plan.library") : t("plan.noLibrary")}</span>
        </li>
      </ul>
      {action}
    </li>
  );
}

/** Personal workspaces can't take Team: the way there is a team workspace. */
function TeamCard() {
  const team = PLANS.team;
  return (
    <li className="flex flex-col rounded-2xl border border-dashed border-line-strong bg-paper p-5">
      <span className="flex items-center gap-2 font-display text-[19px] font-semibold">
        <Users size={18} aria-hidden className="text-primary" /> {team.name}
      </span>
      <p className="mt-1 text-[13px] text-muted">{t("plan.teamCard.body")}</p>
      <p className="mt-4">
        <span className="num font-display text-[22px] font-semibold">{dzd(team.price.month)}</span>
        <span className="text-[13px] text-muted"> {t("plan.perSeatMonth")}</span>
      </p>
      <ul className="mt-4 mb-5 flex-1 space-y-2 text-[13.5px]">
        {(["invite", "assign", "inbox"] as const).map((k) => (
          <li key={k} className="flex items-start gap-2">
            <Sparkles size={15} aria-hidden className="mt-0.5 shrink-0 text-primary" /> {t(`plan.teamCard.${k}`)}
          </li>
        ))}
      </ul>
      <CreateTeamButton className="btn w-full" />
    </li>
  );
}

/** Every plan side by side, the rows people compare on. */
function Compare({ ids, current, team }: { ids: PlanId[]; current: PlanId; team: boolean }) {
  const yes = <Check size={16} aria-label={t("plan.yes")} className="mx-auto text-good" />;
  const no = <Minus size={16} aria-label={t("plan.no")} className="mx-auto text-faint" />;
  const rows: { label: string; cell: (p: Plan) => React.ReactNode }[] = [
    { label: t("plan.row.monthly"), cell: (p) => dzd(p.price.month) + (p.perSeat ? ` ${t("plan.perSeatShort")}` : "") },
    { label: t("plan.row.yearly"), cell: (p) => dzd(p.price.year) + (p.perSeat ? ` ${t("plan.perSeatShort")}` : "") },
    { label: t("plan.row.projects"), cell: (p) => (p.perSeat ? t("plan.perSeatN", { n: p.projects }) : String(p.projects)) },
    { label: t("plan.row.storage"), cell: (p) => (p.perSeat ? t("plan.perSeatN", { n: formatBytes(p.storage) }) : formatBytes(p.storage)) },
    { label: t("plan.row.members"), cell: (p) => (p.perSeat ? t("plan.fromN", { n: p.minSeats }) : t("plan.justYou")) },
    { label: t("plan.row.unlimited"), cell: () => yes },
    { label: t("plan.row.ai"), cell: (p) => (p.ai ? yes : no) },
    { label: t("plan.row.library"), cell: (p) => (p.library ? yes : no) },
    // Only worth a row where it can be had.
    ...(team ? [{ label: t("plan.row.assign"), cell: (p: Plan) => (p.perSeat ? yes : no) }] : []),
  ];
  return (
    <div className="sheet overflow-x-auto">
      <table className="w-full text-[13.5px]">
        <caption className="sr-only">{t("plan.compareTitle")}</caption>
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className="px-4 py-3 text-left font-medium text-muted">
              <span className="sr-only">{t("plan.row.what")}</span>
            </th>
            {ids.map((id) => (
              <th key={id} scope="col" className={`px-4 py-3 text-center font-display text-[15px] font-semibold ${id === current ? "text-primary" : ""}`}>
                {PLANS[id].name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className="px-4 py-2.5 text-left font-normal text-muted">
                {r.label}
              </th>
              {ids.map((id) => (
                <td key={id} className="num px-4 py-2.5 text-center">
                  {r.cell(PLANS[id])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
