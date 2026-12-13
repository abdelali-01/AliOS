"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Box,
  Briefcase,
  Building2,
  Camera,
  Check,
  Clapperboard,
  Code,
  CornerDownLeft,
  DraftingCompass,
  ImagePlus,
  Languages,
  LayoutTemplate,
  Megaphone,
  MessagesSquare,
  Music,
  PenLine,
  PenTool,
  Plus,
  Shapes,
  Video,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";
import { t, type MessageKey } from "@/lib/i18n";
import type { TeamSize, WorkField, WorkKind } from "@/lib/db/schema";
import { MAX_FIELDS, TEAM_SIZES, WORK_FIELDS, WORK_KINDS, teamSizeFor, toggleField, type StepId } from "@/lib/onboarding";
import { buddyName as nameOf } from "@/lib/buddy/name";
import { CURRENCIES } from "@/lib/stages";
import { LOGO_MAX_LENGTH } from "@/lib/blocks";
import { BrandMark } from "@/components/brand";
import { BuddyLive, BuddySays } from "@/components/buddy/buddy-live";
import { applyTheme, useTheme, type Theme } from "@/components/theme-toggle";
import { removeLogo, saveLogo } from "@/app/actions/settings";
import {
  finishOnboarding,
  rememberStep,
  saveName,
  saveRhythm,
  saveWorkFields,
  saveWorkKind,
  saveWorkspace,
  skipOnboarding,
  type StepResult,
} from "@/app/actions/onboarding";

type Currency = (typeof CURRENCIES)[number];

type Initial = {
  name: string;
  buddyName: string;
  workKind: WorkKind | null;
  workFields: WorkField[];
  workFieldOther: string;
  teamSize: TeamSize | null;
  businessName: string;
  baseCurrency: string;
  logo: string | null;
  goalMinutes: number;
  blockMinutes: number;
  weekdaysOnly: boolean;
};

const KIND_ICONS: Record<WorkKind, LucideIcon> = { freelancer: Briefcase, agency: Building2, other: Shapes };

const FIELD_ICONS: Record<WorkField, LucideIcon> = {
  developer: Code,
  uiux: LayoutTemplate,
  graphic: PenTool,
  video: Video,
  film: Clapperboard,
  photo: Camera,
  motion: WandSparkles,
  "3d": Box,
  writer: PenLine,
  marketing: Megaphone,
  consulting: MessagesSquare,
  translation: Languages,
  audio: Music,
  architecture: DraftingCompass,
  other: Plus,
};

/** How a step that didn't save is named on the last screen. */
const FAILED_LABEL: Record<StepId, MessageKey> = {
  name: "onboarding.name.label",
  work: "onboarding.done.rows.work",
  field: "onboarding.done.rows.fields",
  workspace: "onboarding.done.rows.workspace",
  look: "onboarding.done.rows.look",
  focus: "onboarding.done.rows.focus",
};

const GOALS = [120, 240, 360];
const BLOCKS = [25, 50, 90];
const withOption = (options: number[], value: number) => (options.includes(value) ? options : [...options, value].sort((a, b) => a - b));
const hours = (m: number) => (Number.isInteger(m / 60) ? String(m / 60) : (m / 60).toFixed(1));

type Nav = "push" | "replace" | "none";

/**
 * First-run setup (P8.1): one calm question per screen, text first. It moves
 * on at once and saves each answer in the background; what didn't save is
 * offered again on the last screen. Enter continues, the browser's Back goes
 * to the previous step, "Set up later" leaves from anywhere. Finishing
 * introduces the buddy and starts the tour.
 */
export function Wizard({ steps, start, initial }: { steps: StepId[]; start: StepId; initial: Initial }) {
  const [index, setIndex] = useState(Math.max(0, steps.indexOf(start)));
  const [dir, setDir] = useState<"ob-fwd" | "ob-back">("ob-fwd");
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<StepId[]>([]);
  const [finishing, startFinish] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);
  const nav = useRef<Nav>("replace");
  const pushes = useRef(0);
  const current = useRef(index);
  const mounted = useRef(false);
  const savers = useRef(new Map<StepId, () => Promise<StepResult>>());
  const inflight = useRef(new Set<Promise<unknown>>());

  const [name, setName] = useState(initial.name);
  const [kind, setKind] = useState<WorkKind | null>(initial.workKind);
  const [fields, setFields] = useState<WorkField[]>(initial.workFields);
  const [other, setOther] = useState(initial.workFieldOther);
  const [size, setSize] = useState<TeamSize | null>(initial.teamSize === "solo" ? null : initial.teamSize);
  const [workspace, setWorkspace] = useState(initial.businessName);
  const [currency, setCurrency] = useState(initial.baseCurrency);
  const [logo, setLogo] = useState(initial.logo);
  const [goal, setGoal] = useState(initial.goalMinutes);
  const [block, setBlock] = useState(initial.blockMinutes);
  const [weekdays, setWeekdays] = useState(initial.weekdaysOnly);
  const [buddy, setBuddy] = useState(initial.buddyName);
  const theme = useTheme();

  const done = index >= steps.length;
  const step = done ? null : steps[index];
  const firstName = name.trim().split(/\s+/)[0] ?? "";
  const oli = nameOf(buddy.trim() || null);

  // Keep the place: history (so Back is the previous step), the URL (reload) and the account (another day).
  useEffect(() => {
    current.current = index;
    const key = step ?? "done";
    if (nav.current !== "none") {
      const url = new URL(window.location.href);
      url.searchParams.set("step", key);
      if (nav.current === "push") window.history.pushState({ ob: index }, "", url);
      else window.history.replaceState({ ob: index }, "", url);
    }
    nav.current = "push";
    if (step) rememberStep(step).catch(() => {});
    // Screen readers and keyboards start at the new question; not on the first screen, where the field has focus.
    // A step that puts the cursor in its field keeps it there.
    const form = heading.current?.closest("form");
    if (mounted.current && !form?.contains(document.activeElement)) heading.current?.focus({ preventScroll: true });
    mounted.current = true;
  }, [index, step]);

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const to = typeof e.state?.ob === "number" ? (e.state.ob as number) : null;
      if (to === null) return;
      pushes.current = Math.max(0, pushes.current + (to < current.current ? -1 : 1));
      nav.current = "none";
      setDir(to < current.current ? "ob-back" : "ob-fwd");
      setError(null);
      setIndex(Math.min(to, steps.length));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [steps.length]);

  const forward = () => {
    setError(null);
    setDir("ob-fwd");
    pushes.current += 1;
    nav.current = "push";
    setIndex(index + 1);
  };
  const back = () => {
    setError(null);
    if (pushes.current > 0) return window.history.back();
    setDir("ob-back");
    nav.current = "replace";
    setIndex(Math.max(0, index - 1));
  };

  /** Saves in the background; a failure is kept to offer again at the end. */
  const track = (s: StepId, saver: () => Promise<StepResult>) => {
    savers.current.set(s, saver);
    const p = saver()
      .catch((): StepResult => ({ error: t("onboarding.errors.generic") }))
      .then((r) => setFailed((f) => ("error" in r ? [...f.filter((x) => x !== s), s] : f.filter((x) => x !== s))));
    inflight.current.add(p);
    p.finally(() => inflight.current.delete(p));
  };

  /** What's wrong with this step's answer, checked here so it never waits on the server. */
  const problem = (s: StepId): string | null => {
    if (s === "name" && name.trim().length < 2) return t("onboarding.errors.name");
    if (s === "field" && !fields.length) return t("onboarding.errors.fields");
    if (s === "field" && fields.includes("other") && !other.trim()) return t("onboarding.errors.other");
    if (s === "workspace" && !workspace.trim()) return t("onboarding.errors.businessName");
    return null;
  };

  const saverFor = (s: StepId): (() => Promise<StepResult>) | null => {
    switch (s) {
      case "name": {
        const v = name;
        return () => saveName(v);
      }
      case "work":
        return kind ? () => saveWorkKind(kind) : null;
      case "field": {
        const input = { fields, other: fields.includes("other") ? other : undefined, teamSize: teamSizeFor(kind, size) };
        return () => saveWorkFields(input);
      }
      case "workspace": {
        const input = { businessName: workspace, baseCurrency: currency as Currency };
        const logoNow = logo;
        const logoChanged = logoNow !== initial.logo;
        return async () => {
          const res = await saveWorkspace(input);
          if ("error" in res || !logoChanged) return res;
          const saved = logoNow ? await saveLogo(logoNow) : await removeLogo();
          return saved?.error ? { error: saved.error } : res;
        };
      }
      case "focus": {
        const input = { goalMinutes: goal, blockMinutes: block, weekdaysOnly: weekdays };
        return () => saveRhythm(input);
      }
      default:
        return null;
    }
  };

  const next = (e: React.FormEvent) => {
    e.preventDefault();
    if (!step) return;
    const wrong = problem(step);
    if (wrong) return setError(wrong);
    const saver = saverFor(step);
    if (saver) track(step, saver);
    forward();
  };

  const pickKind = (k: WorkKind) => {
    setKind(k);
    track("work", () => saveWorkKind(k));
    forward();
  };

  const retry = () => failed.forEach((s) => savers.current.get(s) && track(s, savers.current.get(s)!));
  const finish = () =>
    startFinish(async () => {
      await Promise.allSettled([...inflight.current]);
      await finishOnboarding(buddy);
    });

  const title = (() => {
    switch (step) {
      case "name":
        return t("onboarding.name.title");
      case "work":
        return t("onboarding.work.title", { name: firstName });
      case "field":
        return kind === "agency" ? t("onboarding.field.titleTeam") : t("onboarding.field.title");
      case "workspace":
        return t("onboarding.workspace.title");
      case "look":
        return index === 0 ? t("onboarding.look.titleFirst", { name: firstName }) : t("onboarding.look.title");
      case "focus":
        return t("onboarding.focus.title");
      default:
        return "";
    }
  })();
  const body = step === "focus" ? t("onboarding.focus.body", { buddy: oli }) : step ? t(`onboarding.${step}.body` as MessageKey) : "";
  const last = index === steps.length - 1;

  return (
    <div className="flex min-h-dvh flex-col bg-paper">
      <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-2 sm:px-8 sm:pt-6">
        <BrandMark className="text-[19px] text-ink" size={28} />
        {done ? <span /> : <Dots index={index} total={steps.length} />}
        <div className="flex justify-end">
          {!done && (
            <form action={skipOnboarding}>
              <button type="submit" className="btn btn-ghost btn-sm text-muted" title={t("onboarding.skipAllHint")}>
                {t("onboarding.skipAll")}
              </button>
            </form>
          )}
        </div>
      </header>

      <main className="flex flex-1 justify-center px-5 pt-6 sm:pt-14">
        <div className="flex w-full max-w-[460px] flex-col">
          {step && (
            <form key={step} onSubmit={next} noValidate className={`flex flex-1 flex-col ${dir}`} aria-describedby={error ? "ob-error" : undefined}>
              <p className="num text-[13px] font-semibold text-muted">{t("onboarding.progress", { n: index + 1, total: steps.length })}</p>
              <h1 ref={heading} tabIndex={-1} className="mt-2.5 font-display text-[28px] leading-[1.12] font-semibold tracking-[-0.025em] outline-none sm:text-[34px]">
                {title}
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-muted">{body}</p>

              <div className="mt-7">
                {step === "name" && <NameStep value={name} onChange={setName} invalid={!!error} />}
                {step === "work" && <WorkStep value={kind} onPick={pickKind} label={title} />}
                {step === "field" && (
                  <FieldStep
                    fields={fields}
                    onToggle={(f) => {
                      setError(null);
                      setFields((cur) => toggleField(cur, f));
                    }}
                    other={other}
                    setOther={setOther}
                    askSize={kind !== "freelancer"}
                    size={size}
                    setSize={setSize}
                  />
                )}
                {step === "workspace" && (
                  <WorkspaceStep name={workspace} setName={setWorkspace} kind={kind} currency={currency} setCurrency={setCurrency} logo={logo} setLogo={setLogo} invalid={!!error} />
                )}
                {step === "look" && <LookStep value={theme} />}
                {step === "focus" && <FocusStep goal={goal} setGoal={setGoal} block={block} setBlock={setBlock} weekdays={weekdays} setWeekdays={setWeekdays} />}
              </div>

              {error && (
                <p id="ob-error" role="alert" className="mt-3 text-[14px] font-medium text-late">
                  {error}
                </p>
              )}

              {step !== "work" && (
                // On phones it rides above the keyboard.
                <div className="sticky bottom-0 -mx-5 mt-auto bg-paper/95 px-5 pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:mx-0 sm:mt-8 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
                  <button type="submit" className="btn btn-primary h-12 w-full justify-center text-[15.5px]">
                    {last ? t("onboarding.finish") : t("onboarding.continue")}
                    <CornerDownLeft size={14} aria-hidden className="opacity-70 max-sm:hidden" />
                    <span className="sr-only">{t("onboarding.enter")}</span>
                  </button>
                </div>
              )}
              {step === "work" && <p className="mt-4 text-[13px] text-faint">{t("onboarding.work.pick")}</p>}
              {index > 0 && (
                <button type="button" onClick={back} className="btn btn-ghost btn-sm mt-2 mb-6 self-start text-muted">
                  <ArrowLeft size={15} aria-hidden /> {t("onboarding.back")}
                </button>
              )}
            </form>
          )}

          {done && (
            <Done
              firstName={firstName}
              buddy={buddy}
              setBuddy={setBuddy}
              oli={oli}
              rows={[
                ...(steps.includes("work") && kind ? [{ k: t("onboarding.done.rows.work"), v: t(`onboarding.work.${kind}.title` as MessageKey) }] : []),
                ...(steps.includes("field") && fields.length
                  ? [{ k: t("onboarding.done.rows.fields"), v: fields.map((f) => (f === "other" && other.trim() ? other.trim() : t(`onboarding.field.items.${f}` as MessageKey))).join(", ") }]
                  : []),
                ...(steps.includes("workspace") && workspace.trim() ? [{ k: t("onboarding.done.rows.workspace"), v: `${workspace.trim()} · ${currency}` }] : []),
                { k: t("onboarding.done.rows.look"), v: t(`onboarding.look.${theme}` as MessageKey) },
                {
                  k: t("onboarding.done.rows.focus"),
                  v: weekdays
                    ? t("onboarding.done.weekdays", { line: t("onboarding.done.focusLine", { h: hours(goal), m: block }) })
                    : t("onboarding.done.focusLine", { h: hours(goal), m: block }),
                },
              ]}
              failed={failed.map((s) => t(FAILED_LABEL[s]))}
              retry={retry}
              finish={finish}
              finishing={finishing}
            />
          )}
        </div>
      </main>
    </div>
  );
}

function Dots({ index, total }: { index: number; total: number }) {
  return (
    <ol className="flex gap-1.5" aria-label={t("onboarding.progressLabel")}>
      {Array.from({ length: total }, (_, i) => (
        <li key={i} aria-current={i === index ? "step" : undefined} className={`h-2 rounded-full transition-all duration-300 ${i <= index ? "w-5 bg-primary" : "w-2 bg-line-strong"}`}>
          <span className="sr-only">{t("onboarding.progress", { n: i + 1, total })}</span>
        </li>
      ))}
    </ol>
  );
}

function NameStep({ value, onChange, invalid }: { value: string; onChange: (v: string) => void; invalid: boolean }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label">
        {t("onboarding.name.label")}
      </label>
      <input id={id} className="input h-12 text-[16px]" value={value} onChange={(e) => onChange(e.target.value)} autoComplete="name" maxLength={80} aria-invalid={invalid || undefined} autoFocus />
    </div>
  );
}

function WorkStep({ value, onPick, label }: { value: WorkKind | null; onPick: (k: WorkKind) => void; label: string }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid gap-2"
      onKeyDown={(e) => {
        const n = Number(e.key);
        if (e.altKey || e.ctrlKey || e.metaKey || !Number.isInteger(n) || n < 1 || n > WORK_KINDS.length) return;
        e.preventDefault();
        onPick(WORK_KINDS[n - 1]);
      }}
    >
      {WORK_KINDS.map((id, i) => {
        const Icon = KIND_ICONS[id];
        const on = value === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            autoFocus={on || (!value && i === 0)}
            onClick={() => onPick(id)}
            className={`flex min-h-[68px] w-full items-center gap-3.5 rounded-2xl border px-4 py-3 text-left transition-colors ${on ? "border-primary bg-tint" : "border-line bg-surface hover:border-line-strong"}`}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint text-primary">
              <Icon size={19} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{t(`onboarding.work.${id}.title` as MessageKey)}</span>
              <span className="mt-0.5 block text-[13.5px] text-muted">{t(`onboarding.work.${id}.body` as MessageKey)}</span>
            </span>
            {on ? (
              <Check size={18} aria-hidden className="shrink-0 text-primary" />
            ) : (
              <kbd className="num rounded-md border border-line px-1.5 text-[12px] text-faint max-sm:hidden" aria-hidden>
                {i + 1}
              </kbd>
            )}
            {!on && <ArrowRight size={16} aria-hidden className="shrink-0 text-faint sm:hidden" />}
          </button>
        );
      })}
    </div>
  );
}

function FieldStep({
  fields,
  onToggle,
  other,
  setOther,
  askSize,
  size,
  setSize,
}: {
  fields: WorkField[];
  onToggle: (f: WorkField) => void;
  other: string;
  setOther: (v: string) => void;
  askSize: boolean;
  size: TeamSize | null;
  setSize: (v: TeamSize) => void;
}) {
  const otherId = useId();
  const full = fields.length >= MAX_FIELDS;
  return (
    <div className="grid gap-6">
      <fieldset>
        <legend className="mb-2.5 flex w-full items-center justify-between text-[13.5px] font-semibold">
          <span>{t("onboarding.field.label")}</span>
          <span className="num font-medium text-muted" aria-live="polite">
            {t("onboarding.field.count", { n: fields.length })}
          </span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {WORK_FIELDS.map((f) => {
            const Icon = FIELD_ICONS[f];
            const pos = fields.indexOf(f);
            const on = pos >= 0;
            return (
              <button
                key={f}
                type="button"
                aria-pressed={on}
                disabled={!on && full}
                onClick={() => onToggle(f)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 text-[14.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  on ? "border-primary bg-tint" : "border-line bg-surface enabled:hover:border-line-strong"
                }`}
              >
                {on ? <Check size={15} aria-hidden className="text-primary" /> : <Icon size={15} aria-hidden className="text-muted" />}
                {t(`onboarding.field.items.${f}` as MessageKey)}
                {pos === 0 && fields.length > 1 && <span className="rounded-md bg-primary px-1.5 text-[11px] leading-[18px] font-semibold text-on-primary">{t("onboarding.field.main")}</span>}
              </button>
            );
          })}
        </div>
        {full && <p className="hint mt-2.5">{t("onboarding.field.full")}</p>}
      </fieldset>

      {fields.includes("other") && (
        <div>
          <label htmlFor={otherId} className="label">
            {t("onboarding.field.otherLabel")}
          </label>
          <input id={otherId} className="input h-12 text-[16px]" value={other} onChange={(e) => setOther(e.target.value)} placeholder={t("onboarding.field.otherPlaceholder")} maxLength={80} autoFocus />
        </div>
      )}

      {askSize && (
        <fieldset>
          <legend className="label mb-2.5">{t("onboarding.field.team")}</legend>
          <div className="flex flex-wrap gap-2">
            {TEAM_SIZES.filter((s) => s !== "solo").map((s) => (
              <label
                key={s}
                className={`num flex min-h-11 min-w-16 cursor-pointer items-center justify-center rounded-xl border px-3.5 text-[14.5px] font-semibold transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary ${
                  size === s ? "border-primary bg-primary text-on-primary" : "border-line bg-surface hover:border-line-strong"
                }`}
              >
                <input type="radio" name="team-size" value={s} checked={size === s} onChange={() => setSize(s)} className="sr-only" />
                {t(`onboarding.field.sizes.${s}` as MessageKey)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}

function WorkspaceStep({
  name,
  setName,
  kind,
  currency,
  setCurrency,
  logo,
  setLogo,
  invalid,
}: {
  name: string;
  setName: (v: string) => void;
  kind: WorkKind | null;
  currency: string;
  setCurrency: (v: string) => void;
  logo: string | null;
  setLogo: (v: string | null) => void;
  invalid: boolean;
}) {
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [fresh, setFresh] = useState(false);
  const shown = name.trim() || t("onboarding.workspace.fallback");

  const choose = (f: File | undefined) => {
    setLogoError(null);
    if (!f) return;
    if (!/^image\/(png|jpeg)$/.test(f.type) || f.size > (LOGO_MAX_LENGTH * 3) / 4) return setLogoError(t("onboarding.workspace.logoBad"));
    const reader = new FileReader();
    reader.onload = () => {
      setLogo(String(reader.result));
      setFresh(true);
    };
    reader.readAsDataURL(f);
  };

  return (
    <div>
      {/* Their workspace, as it will look. */}
      <div className="mb-6 flex items-center gap-4 rounded-2xl border border-line bg-surface p-4">
        {logo ? (
          <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-[14px] border border-line bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element -- a data URL they just chose */}
            <img src={logo} alt="" className="max-h-full max-w-full object-contain" />
          </span>
        ) : (
          <span className="flex size-14 shrink-0 items-center justify-center rounded-[14px] bg-primary font-display text-[26px] font-bold text-on-primary" aria-hidden>
            {shown[0]?.toUpperCase()}
          </span>
        )}
        <span className="min-w-0">
          <span className="block truncate text-[17px] font-semibold">{shown}</span>
          <span className="block text-[13px] text-muted">
            {kind ? `${t(`onboarding.work.${kind}.title` as MessageKey)} · ` : ""}
            {currency}
          </span>
        </span>
      </div>

      <label htmlFor={id} className="label">
        {t("onboarding.workspace.name")}
      </label>
      <input
        id={id}
        className="input h-12 text-[16px]"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={t("onboarding.workspace.namePlaceholder")}
        autoComplete="organization"
        maxLength={120}
        aria-invalid={invalid || undefined}
        autoFocus
      />

      <div className="mt-5 flex items-center justify-between gap-3 text-[14px]">
        <span>
          <span className="text-muted">{t("onboarding.workspace.currency")}</span>{" "}
          <b className="font-semibold">
            {currency} · {t(`onboarding.workspace.currencies.${currency}` as MessageKey)}
          </b>
        </span>
        <button type="button" className="btn btn-ghost btn-sm -mr-2 text-primary" onClick={() => setPicking((v) => !v)} aria-expanded={picking}>
          {t("onboarding.workspace.change")}
        </button>
      </div>
      {picking && (
        <div className="mt-1 flex gap-1.5" role="radiogroup" aria-label={t("onboarding.workspace.currency")}>
          {CURRENCIES.map((c) => (
            <label
              key={c}
              className={`flex min-h-10 min-w-[72px] cursor-pointer items-center justify-center rounded-xl border px-3 text-[14px] font-semibold transition-colors has-focus-visible:outline-2 has-focus-visible:outline-primary ${
                currency === c ? "border-primary bg-primary text-on-primary" : "border-line bg-surface hover:border-line-strong"
              }`}
            >
              <input
                type="radio"
                name="currency"
                value={c}
                checked={currency === c}
                onChange={() => {
                  setCurrency(c);
                  setPicking(false);
                }}
                className="sr-only"
              />
              {c}
            </label>
          ))}
        </div>
      )}

      <div className="mt-3 flex items-center justify-between gap-3 text-[14px]">
        <span className="min-w-0">
          <span className="text-muted">{t("onboarding.workspace.logo")}</span>{" "}
          {logo ? (
            fresh ? (
              <b className="font-semibold">{t("onboarding.workspace.logoPending")}</b>
            ) : (
              <Check size={15} aria-hidden className="inline text-good" />
            )
          ) : (
            <b className="font-semibold">{t("onboarding.workspace.logoNone")}</b>
          )}
        </span>
        <input ref={file} type="file" accept="image/png,image/jpeg" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => choose(e.currentTarget.files?.[0])} />
        {logo ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm -mr-2 text-primary"
            onClick={() => {
              setLogo(null);
              setFresh(false);
            }}
          >
            {t("onboarding.workspace.logoRemove")}
          </button>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm -mr-2 text-primary" onClick={() => file.current?.click()}>
            <ImagePlus size={15} aria-hidden /> {t("onboarding.workspace.logoAdd")}
          </button>
        )}
      </div>
      {logoError && (
        <p role="alert" className="mt-1 text-[13.5px] font-medium text-late">
          {logoError}
        </p>
      )}
    </div>
  );
}

const LOOKS: { id: Theme; paper: string; surface: string; line: string; primary: string }[] = [
  { id: "light", paper: "#f5f3fd", surface: "#ffffff", line: "#e2def5", primary: "#4f46e5" },
  { id: "dark", paper: "#0f0e1a", surface: "#181628", line: "#2e2a48", primary: "#8b85f5" },
  { id: "system", paper: "linear-gradient(90deg,#f5f3fd 50%,#0f0e1a 50%)", surface: "#ffffff", line: "#cfc9ee", primary: "#6d66ee" },
];

function LookStep({ value }: { value: Theme }) {
  return (
    <div role="radiogroup" aria-label={t("onboarding.look.title")} className="grid grid-cols-3 gap-2.5">
      {LOOKS.map((l) => {
        const on = value === l.id;
        return (
          <button
            key={l.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => applyTheme(l.id)}
            className={`rounded-2xl bg-surface p-2.5 text-left transition-colors ${on ? "border-2 border-primary" : "border border-line hover:border-line-strong"}`}
          >
            <span className="block h-[78px] rounded-[10px] p-2.5" style={{ background: l.paper, border: `1px solid ${l.line}` }} aria-hidden>
              <span className="block h-2.5 w-[56%] rounded-full" style={{ background: l.primary }} />
              <span className="mt-2 block h-6 w-[80%] rounded-md" style={{ background: l.surface, border: `1px solid ${l.line}` }} />
            </span>
            <span className="mt-2.5 flex items-center justify-between text-[14px] font-semibold">
              {t(`onboarding.look.${l.id}` as MessageKey)}
              {on && <Check size={15} aria-hidden className="text-primary" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function FocusStep({
  goal,
  setGoal,
  block,
  setBlock,
  weekdays,
  setWeekdays,
}: {
  goal: number;
  setGoal: (v: number) => void;
  block: number;
  setBlock: (v: number) => void;
  weekdays: boolean;
  setWeekdays: (v: boolean) => void;
}) {
  const id = useId();
  const select = "cursor-pointer rounded-[10px] border-0 bg-tint px-2 py-0.5 font-semibold text-primary";
  return (
    <div>
      <p className="rounded-2xl border border-line bg-surface p-5 font-display text-[20px] leading-[2] tracking-[-0.01em] sm:text-[21px]">
        {t("onboarding.focus.want")}{" "}
        <select aria-label={t("onboarding.focus.goalLabel")} value={goal} onChange={(e) => setGoal(Number(e.target.value))} className={select}>
          {withOption(GOALS, goal).map((m) => (
            <option key={m} value={m}>
              {t("onboarding.focus.hours", { n: hours(m) })}
            </option>
          ))}
        </select>{" "}
        {t("onboarding.focus.aDay")}{" "}
        <select aria-label={t("onboarding.focus.blockLabel")} value={block} onChange={(e) => setBlock(Number(e.target.value))} className={select}>
          {withOption(BLOCKS, block).map((m) => (
            <option key={m} value={m}>
              {t("onboarding.focus.minutes", { n: m })}
            </option>
          ))}
        </select>{" "}
        {t("onboarding.focus.sessions")}
      </p>
      <div className="mt-5 flex items-center justify-between gap-4">
        <label htmlFor={id} className="cursor-pointer">
          <span className="block text-[14.5px] font-semibold">{t("onboarding.focus.weekdays")}</span>
          <span className="block text-[13px] text-muted">{t("onboarding.focus.weekdaysHint")}</span>
        </label>
        <input id={id} type="checkbox" role="switch" className="switch shrink-0" checked={weekdays} onChange={(e) => setWeekdays(e.target.checked)} />
      </div>
    </div>
  );
}

function Done({
  firstName,
  buddy,
  setBuddy,
  oli,
  rows,
  failed,
  retry,
  finish,
  finishing,
}: {
  firstName: string;
  buddy: string;
  setBuddy: (v: string) => void;
  oli: string;
  rows: { k: string; v: string }[];
  failed: string[];
  retry: () => void;
  finish: () => void;
  finishing: boolean;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  // What Oli says: hello first; a reaction once a new name has settled; a line when poked.
  const hello = t("onboarding.done.say", { name: firstName, buddy: oli });
  const [line, setLine] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const pokes = useRef(0);
  const named = useRef(buddy);
  useEffect(() => {
    if (named.current === buddy) return;
    const timer = window.setTimeout(() => {
      named.current = buddy;
      setLine(buddy.trim() ? t("onboarding.done.renamed", { buddy: oli }) : null);
    }, 700);
    return () => clearTimeout(timer);
  }, [buddy, oli]);
  const poke = () => setLine(t(`onboarding.done.pokes.${pokes.current++ % 4}` as MessageKey));
  return (
    <section className="pb-10 text-center" aria-labelledby={`${id}-title`}>
      <h1 id={`${id}-title`} ref={heading} tabIndex={-1} className="font-display text-[28px] leading-[1.12] font-semibold tracking-[-0.025em] outline-none sm:text-[34px]">
        {t("onboarding.done.title", { name: firstName })}
      </h1>
      <div className="buddy-meet mt-7">
        <BuddyLive size={92} look={naming ? "down" : undefined} onPoke={poke} />
        <BuddySays text={line ?? hello} className="buddy-meet-says" />
      </div>
      <div className="mt-5 flex items-center justify-center gap-2.5">
        <label htmlFor={id} className="text-[13.5px] text-muted">
          {t("onboarding.done.callMe")}
        </label>
        <input
          id={id}
          value={buddy}
          onChange={(e) => setBuddy(e.target.value)}
          onFocus={() => setNaming(true)}
          onBlur={() => setNaming(false)}
          placeholder={nameOrDefault()}
          maxLength={24}
          autoComplete="off"
          className="input h-10 w-40 text-center text-[16px] font-semibold"
        />
      </div>

      <ul aria-label={t("onboarding.done.summaryLabel")} className="mt-6 rounded-2xl border border-line bg-surface px-4 py-1.5 text-left">
        {rows.map((r) => (
          <li key={r.k} className="flex items-center gap-3 border-b border-line py-2.5 text-[14px] last:border-b-0">
            <Check size={17} strokeWidth={2.6} aria-hidden className="shrink-0 text-good" />
            <span className="w-[86px] shrink-0 text-muted">{r.k}</span>
            <b className="min-w-0 truncate font-semibold">{r.v}</b>
          </li>
        ))}
      </ul>

      {failed.length > 0 && (
        <div role="alert" className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-late-soft px-3.5 py-2.5 text-left text-[13.5px] font-medium text-late">
          <span>{t("onboarding.done.failed", { steps: failed.join(", ") })}</span>
          <button type="button" className="shrink-0 font-semibold underline-offset-2 hover:underline" onClick={retry}>
            {t("onboarding.done.retry")}
          </button>
        </div>
      )}

      <button type="button" className="btn btn-primary mt-6 h-12 w-full justify-center text-[15.5px]" onClick={finish} disabled={finishing} aria-busy={finishing}>
        {finishing ? t("onboarding.done.starting") : t("onboarding.done.start")}
        {!finishing && <ArrowRight size={16} aria-hidden />}
      </button>
      <p className="mt-3 text-[13px] text-faint">{t("onboarding.done.startHint")}</p>
    </section>
  );
}

const nameOrDefault = () => nameOf(null);
