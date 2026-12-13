"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  Compass,
  Handshake, FileText,
  ImageIcon,
  MoreHorizontal,
  Sparkles,
  Timer,
  UserPlus,
  Users,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";
import { t } from "@/lib/i18n";
import { faceReact } from "@/lib/face";
import { groupsOf, nextItem, type ChecklistIcon, type ChecklistItem } from "@/lib/onboarding";
import { Face } from "@/components/face";
import { Menu, MenuItem } from "@/components/ui/menu";
import { celebrateChecklist, deferItem, dismissChecklist, restartTour } from "@/app/actions/onboarding";
import { startTour } from "./buddy-tour";

const ICONS: Record<ChecklistIcon, LucideIcon> = {
  wand: WandSparkles,
  compass: Compass,
  building: Building2,
  image: ImageIcon,
  "user-plus": UserPlus,
  handshake: Handshake,
  "file-text": FileText,
  timer: Timer,
  calendar: CalendarDays,
  sparkles: Sparkles,
  users: Users,
};

/** The tour's item starts the tour where you are; every other item is a link to where it's done. */
function takeTour() {
  restartTour()
    .catch(() => {})
    .finally(() => startTour());
}

/**
 * "Set up AliOS" (P8.1): a slim card beside Home's work, never in its way.
 * One next step up top with a button straight to it, the rest in sections
 * that fold. Items tick themselves from real data. Wide screens get it in the
 * right column; narrower ones a single row under the greeting that opens up.
 */
export function SetupCard({ items, later: savedLater }: { items: ChecklistItem[]; later: string[] }) {
  const [later, setLater] = useState(savedLater);
  const [, run] = useTransition();
  const done = items.filter((i) => i.done).length;
  const total = items.length;
  const all = done === total;
  const next = nextItem(items, later);

  useEffect(() => {
    if (!all) return;
    faceReact("won", { spot: "home-setup" });
    celebrateChecklist().catch(() => {});
  }, [all]);

  const defer = (id: string) => {
    setLater((l) => [...l.filter((x) => x !== id), id]);
    run(() => deferItem(id));
  };

  const shared = { items, next, later, done, total, all, defer };
  return (
    <>
      <div className="min-[1320px]:hidden" data-tour="home-setup">
        <CompactCard {...shared} />
      </div>
      <div className="hidden min-[1320px]:block" data-tour="home-setup">
        <FullCard {...shared} />
      </div>
    </>
  );
}

type Shared = { items: ChecklistItem[]; next: ChecklistItem | null; later: string[]; done: number; total: number; all: boolean; defer: (id: string) => void };

function FullCard({ items, next, later, done, total, all, defer }: Shared) {
  return (
    <section aria-labelledby="setup-h" data-buddy-card="home-setup" className="overflow-hidden rounded-2xl border border-line bg-surface">
      <Header done={done} total={total} all={all} />
      {all ? (
        <AllSet />
      ) : (
        <>
          {next && <NextStep item={next} deferred={later.includes(next.id)} onLater={() => defer(next.id)} />}
          <Groups items={items} next={next} later={later} />
        </>
      )}
    </section>
  );
}

function CompactCard({ items, next, later, done, total, all, defer }: Shared) {
  const [open, setOpen] = useState(false);
  const actions = (
    <>
      {next && <ItemAction item={next} className="btn btn-primary btn-sm max-sm:flex-1 max-sm:justify-center" />}
      {!all && (
        <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} aria-controls="setup-compact-more" onClick={() => setOpen((o) => !o)}>
          {open ? t("onboarding.card.less") : t("onboarding.card.all")}
          <ChevronDown size={15} aria-hidden className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
        </button>
      )}
    </>
  );
  return (
    <section aria-labelledby="setup-h-compact" className="mb-6 overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex items-center gap-3 p-4 max-sm:pb-3">
        <Ring done={done} total={total} size={44} />
        <div className="min-w-0 flex-1">
          <h2 id="setup-h-compact" className="truncate text-[15px] font-semibold">
            {all ? t("onboarding.checklist.allDone") : t("onboarding.checklist.title")}
          </h2>
          <p className="truncate text-[13px] text-muted">
            <span className="num">{t("onboarding.checklist.progress", { done, total })}</span>
            {next && (
              <>
                {" · "}
                {t("onboarding.card.nextShort", { step: t(next.title) })}
              </>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 max-sm:hidden">{actions}</div>
        <CardMenu />
      </div>
      {/* Phones: the action gets a full row of its own, in reach of the thumb. */}
      {!all && <div className="flex items-center gap-2 px-4 pb-4 sm:hidden">{actions}</div>}
      {open && !all && (
        <div id="setup-compact-more" className="border-t border-line">
          {next && <NextStep item={next} deferred={later.includes(next.id)} onLater={() => defer(next.id)} />}
          <Groups items={items} next={next} later={later} />
        </div>
      )}
    </section>
  );
}

function Ring({ done, total, size }: { done: number; total: number; size: number }) {
  const ratio = total ? done / total : 0;
  const stroke = size > 50 ? 5 : 4;
  const r = size / 2 - stroke;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} aria-hidden>
      <svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-line" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          className="stroke-primary transition-[stroke-dashoffset] duration-700 ease-out"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - ratio)}
        />
      </svg>
      <span className="num absolute inset-0 flex items-center justify-center text-[12.5px] font-bold">{Math.round(ratio * 100)}%</span>
    </div>
  );
}

function Header({ done, total, all }: { done: number; total: number; all: boolean }) {
  return (
    <header className="flex items-center gap-3.5 p-5 pb-4">
      <Ring done={done} total={total} size={56} />
      <div className="min-w-0 flex-1">
        <h2 id="setup-h" className="font-display text-[17px] leading-tight font-semibold">
          {all ? t("onboarding.checklist.allDone") : t("onboarding.checklist.title")}
        </h2>
        <p className="num mt-0.5 text-[13.5px] text-muted">{t("onboarding.checklist.progress", { done, total })}</p>
      </div>
      <CardMenu />
    </header>
  );
}

function CardMenu() {
  return (
    <Menu label={t("onboarding.card.menu")} trigger={<MoreHorizontal size={18} aria-hidden />} triggerClassName="icon-btn size-9 shrink-0 text-muted hover:text-ink">
      <MenuItem onSelect={takeTour}>
        <Compass size={16} aria-hidden /> {t("onboarding.card.tourAgain")}
      </MenuItem>
      <MenuItem onSelect={() => dismissChecklist()}>{t("onboarding.checklist.dismiss")}</MenuItem>
    </Menu>
  );
}

function ItemAction({ item, className }: { item: ChecklistItem; className: string }) {
  const label = (
    <>
      {t(item.cta)} <ArrowRight size={15} aria-hidden />
    </>
  );
  return item.id === "tour" ? (
    <button type="button" className={className} onClick={takeTour}>
      {label}
    </button>
  ) : (
    <Link href={item.href} className={className}>
      {label}
    </Link>
  );
}

function IconTile({ icon, done, size = 36 }: { icon: ChecklistIcon; done: boolean; size?: number }) {
  const Icon = ICONS[icon];
  return (
    <span className="relative shrink-0" style={{ width: size, height: size }} aria-hidden>
      <span className={`flex size-full items-center justify-center rounded-xl border ${done ? "border-line bg-sunken text-faint" : "border-line bg-paper text-ink"}`}>
        <Icon size={size > 40 ? 20 : 17} />
      </span>
      {done && (
        <span className="absolute -right-1 -bottom-1 flex size-4.5 items-center justify-center rounded-full bg-good text-white ring-2 ring-surface">
          <Check size={11} strokeWidth={3.5} />
        </span>
      )}
    </span>
  );
}

function NextStep({ item, deferred, onLater }: { item: ChecklistItem; deferred: boolean; onLater: () => void }) {
  return (
    <div className="mx-4 mb-4 rounded-xl border border-primary/30 bg-primary/8 p-4" aria-labelledby="setup-next-h">
      <p className="text-[11.5px] font-bold tracking-[0.08em] text-primary uppercase">{deferred ? t("onboarding.card.stillToDo") : t("onboarding.card.next")}</p>
      <div className="mt-2.5 flex items-start gap-3">
        <IconTile icon={item.icon} done={false} size={42} />
        <div className="min-w-0">
          <h3 id="setup-next-h" className="text-[15px] leading-snug font-semibold">
            {t(item.title)}
          </h3>
          <p className="mt-0.5 text-[13px] leading-snug text-muted">{t(item.hint)}</p>
        </div>
      </div>
      <div className="mt-3.5 flex items-center gap-2">
        <ItemAction item={item} className="btn btn-primary flex-1 justify-center" />
        {!deferred && (
          <button type="button" className="btn btn-ghost" onClick={onLater}>
            {t("onboarding.card.later")}
          </button>
        )}
      </div>
    </div>
  );
}

function Groups({ items, next, later }: { items: ChecklistItem[]; next: ChecklistItem | null; later: string[] }) {
  const groups = groupsOf(items);
  return (
    <ul className="divide-y divide-line border-t border-line">
      {groups.map((g, gi) => {
        const complete = g.done === g.items.length;
        return (
          <li key={g.id}>
            <details className="group/sec" open={!!next && g.items.some((i) => i.id === next.id)}>
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-5 py-2.5 hover:bg-sunken/60 [&::-webkit-details-marker]:hidden">
                {complete ? (
                  <span className="flex size-5.5 shrink-0 items-center justify-center rounded-full bg-good text-white" aria-hidden>
                    <Check size={12} strokeWidth={3.5} />
                  </span>
                ) : (
                  <span className="num flex size-5.5 shrink-0 items-center justify-center rounded-full border border-line-strong text-[11.5px] font-semibold text-muted" aria-hidden>
                    {gi + 1}
                  </span>
                )}
                <span className={`flex-1 text-[14px] font-semibold ${complete ? "text-muted" : ""}`}>{t(g.title)}</span>
                <span className="num text-[12.5px] text-muted">
                  {g.done}/{g.items.length}
                </span>
                <ChevronDown size={16} aria-hidden className="text-muted transition-transform duration-200 group-open/sec:rotate-180" />
              </summary>
              <ul className="space-y-0.5 px-3 pb-3">
                {g.items.map((item) => (
                  <li key={item.id}>
                    <Row item={item} deferred={!item.done && later.includes(item.id)} />
                  </li>
                ))}
              </ul>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

function Row({ item, deferred }: { item: ChecklistItem; deferred: boolean }) {
  const body = (
    <>
      <IconTile icon={item.icon} done={item.done} />
      <span className="min-w-0 flex-1">
        <span className={`block text-[14px] leading-snug ${item.done ? "text-faint line-through decoration-line-strong" : "font-medium"}`}>
          {t(item.title)}
          {item.done && <span className="sr-only"> {t("onboarding.checklist.doneLabel")}</span>}
        </span>
        {!item.done && <span className="block truncate text-[12.5px] text-muted">{t(item.hint)}</span>}
      </span>
      {deferred && <span className="shrink-0 rounded-md bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-muted">{t("onboarding.card.later")}</span>}
    </>
  );
  const cls = "flex min-h-13 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left";
  if (item.done) return <div className={cls}>{body}</div>;
  return item.id === "tour" ? (
    <button type="button" onClick={takeTour} className={`${cls} hover:bg-sunken`}>
      {body}
    </button>
  ) : (
    <Link href={item.href} className={`${cls} hover:bg-sunken`}>
      {body}
    </Link>
  );
}

function AllSet() {
  return (
    <div className="flex flex-col items-center px-6 pt-2 pb-7 text-center">
      <Face size={64} state="won" />
      <p className="mt-3 text-[14px] text-muted">{t("onboarding.card.allSetBody")}</p>
    </div>
  );
}
