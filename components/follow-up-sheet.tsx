"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { addDays, formatDay, todayISO } from "@/lib/dates";
import {
  CHANNEL_LABEL,
  FOLLOW_UP_CHANNELS,
  FOLLOW_UP_OUTCOMES,
  NEXT_IN,
  OUTCOME_LABEL,
  type FollowUpChannel,
  type FollowUpOutcome,
} from "@/lib/follow-ups";
import { stageLabel } from "@/lib/stages";
import { usePipeline } from "./pipeline-feed";
import { completeFollowUpAction, logFollowUpAction, scheduleFollowUpAction } from "@/app/actions/follow-ups";
import { haptic } from "@/lib/haptics";
import { Modal } from "./ui/modal";
import { useToast } from "./ui/toaster";

export type PlannedFollowUp = { id: string; dueOn: string; channel: string; plan: string | null };

type Lead = { id: string; title: string; stage: string };

/** When it's next: a shortcut, a picked day, or nothing. */
type NextChoice = { kind: "in"; days: number } | { kind: "on" } | { kind: "none" };

/** The next step each outcome suggests, until one is picked by hand. */
const SUGGESTED: Record<FollowUpOutcome, NextChoice> = {
  replied: { kind: "in", days: 2 },
  interested: { kind: "in", days: 2 },
  no_answer: { kind: "in", days: 2 },
  not_now: { kind: "in", days: 14 },
  lost: { kind: "none" },
};


/**
 * Ticks a follow-up done: how it went, what they said, the next touch and the
 * stage if it moved. Without `followUp`, logs one that wasn't planned (or the
 * one due). A bottom sheet on phones, a dialog on wider screens.
 */
export function CompleteFollowUpSheet({
  open,
  onClose,
  lead,
  followUp,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  lead: Lead;
  followUp?: PlannedFollowUp | null;
  /** Called once saved, before the sheet closes (e.g. to drop the row). */
  onDone?: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const uid = useId();
  const today = todayISO();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [channel, setChannel] = useState<FollowUpChannel>((followUp?.channel as FollowUpChannel) ?? "whatsapp");
  const [outcome, setOutcome] = useState<FollowUpOutcome | null>(null);
  const [feedback, setFeedback] = useState("");
  const [next, setNext] = useState<NextChoice>({ kind: "in", days: 2 });
  const [nextTouched, setNextTouched] = useState(false);
  const [nextOn, setNextOn] = useState(addDays(today, 3));
  const [nextPlan, setNextPlan] = useState("");
  const [stage, setStage] = useState("");
  const stages = usePipeline();

  const pickOutcome = (o: FollowUpOutcome) => {
    setOutcome(o);
    if (!nextTouched) setNext(SUGGESTED[o]);
    if (o === "lost" && !stage) setStage("lost");
  };
  const nextDate = next.kind === "in" ? addDays(today, next.days) : next.kind === "on" ? nextOn : null;

  const save = () =>
    start(async () => {
      setError(null);
      const nextInput = nextDate ? { dueOn: nextDate, channel, plan: nextPlan || null } : null;
      const res = followUp
        ? await completeFollowUpAction(followUp.id, { outcome, feedback, next: nextInput, stage: stage || null })
        : await logFollowUpAction(lead.id, { outcome, feedback, channel, nextOn: nextDate, stage: stage || null });
      if ("error" in res) {
        setError(res.error);
        haptic("warn");
        return;
      }
      haptic("success");
      onDone?.();
      onClose();
      toast({ title: nextDate ? `Followed up on ${lead.title}. Next: ${formatDay(nextDate)}.` : `Followed up on ${lead.title}.` });
      const projectId = "projectId" in res.value ? res.value.projectId : null;
      if (projectId) router.push(`/projects/${projectId}`);
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="How did it go?"
      description={
        <>
          {lead.title}
          {followUp?.plan ? <> · {followUp.plan}</> : null}
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Outcome">
          <Chips name={`${uid}-outcome`} value={outcome} onChange={(v) => pickOutcome(v as FollowUpOutcome)} options={FOLLOW_UP_OUTCOMES.map((o) => [o, OUTCOME_LABEL[o]])} />
        </Field>

        <div>
          <label htmlFor={`${uid}-fb`} className="label">What did they say?</label>
          <textarea
            id={`${uid}-fb`}
            rows={3}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="Their answer, objections, what they asked for…"
            className="input resize-none"
          />
        </div>

        <Field label="By">
          <Chips name={`${uid}-ch`} value={channel} onChange={(v) => setChannel(v as FollowUpChannel)} options={FOLLOW_UP_CHANNELS.map((c) => [c, CHANNEL_LABEL[c]])} />
        </Field>

        <Field label="Next follow-up" hint={nextDate ? formatDay(nextDate) : "Nothing planned after this one"}>
          <Chips
            name={`${uid}-next`}
            value={next.kind === "in" ? `in-${next.days}` : next.kind}
            onChange={(v) => {
              setNextTouched(true);
              setNext(v === "on" ? { kind: "on" } : v === "none" ? { kind: "none" } : { kind: "in", days: Number(v.slice(3)) });
            }}
            options={[...NEXT_IN.map((n) => [`in-${n.days}`, n.label] as [string, string]), ["on", "Pick a day"], ["none", "None"]]}
          />
          {next.kind === "on" && (
            <input type="date" aria-label="Next follow-up day" min={today} value={nextOn} onChange={(e) => setNextOn(e.target.value)} className="input mt-2" />
          )}
          {nextDate && (
            <input value={nextPlan} onChange={(e) => setNextPlan(e.target.value)} aria-label="What to do next time" placeholder="Next time: send the revised quote…" className="input mt-2" />
          )}
        </Field>

        <div>
          <label htmlFor={`${uid}-stage`} className="label">Stage</label>
          <select id={`${uid}-stage`} value={stage} onChange={(e) => setStage(e.target.value)} className="input">
            <option value="">Keep at {stageLabel(stages, lead.stage)}</option>
            {stages.filter((s) => s.kind !== "won" && s.key !== lead.stage).map((s) => (
              <option key={s.key} value={s.key}>Move to {s.label}</option>
            ))}
          </select>
        </div>

        {error && <p role="alert" className="text-[13px] text-late">{error}</p>}
        <div className="sticky -bottom-4 -mx-5 -mb-4 flex gap-2 border-t border-line bg-surface px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={onClose} className="btn flex-1 sm:flex-none">Cancel</button>
          <button type="button" onClick={save} disabled={pending} className="btn btn-primary flex-1">
            {pending ? "Saving…" : "Done"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Plans a follow-up on a lead: when, how, and what to say. Several can be planned at once. */
export function ScheduleFollowUpSheet({ open, onClose, lead }: { open: boolean; onClose: () => void; lead: Lead }) {
  const toast = useToast();
  const uid = useId();
  const today = todayISO();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [when, setWhen] = useState("in-1");
  const [on, setOn] = useState(addDays(today, 3));
  const [channel, setChannel] = useState<FollowUpChannel>("whatsapp");
  const [plan, setPlan] = useState("");
  const dueOn = when === "on" ? on : addDays(today, Number(when.slice(3)));

  const save = () =>
    start(async () => {
      setError(null);
      const res = await scheduleFollowUpAction(lead.id, { dueOn, channel, plan });
      if ("error" in res) {
        setError(res.error);
        return;
      }
      haptic("success");
      onClose();
      setPlan("");
      toast({ title: `Follow-up planned for ${formatDay(dueOn)}.` });
    });

  return (
    <Modal open={open} onClose={onClose} title="Plan a follow-up" description={lead.title}>
      <div className="space-y-5">
        <Field label="When" hint={formatDay(dueOn)}>
          <Chips
            name={`${uid}-when`}
            value={when}
            onChange={setWhen}
            options={[["in-0", "Today"], ["in-1", "Tomorrow"], ["in-3", "In 3 days"], ["in-7", "Next week"], ["on", "Pick a day"]]}
          />
          {when === "on" && <input type="date" aria-label="Follow-up day" min={today} value={on} onChange={(e) => setOn(e.target.value)} className="input mt-2" />}
        </Field>
        <Field label="By">
          <Chips name={`${uid}-ch`} value={channel} onChange={(v) => setChannel(v as FollowUpChannel)} options={FOLLOW_UP_CHANNELS.map((c) => [c, CHANNEL_LABEL[c]])} />
        </Field>
        <div>
          <label htmlFor={`${uid}-plan`} className="label">What to say or ask</label>
          <textarea id={`${uid}-plan`} rows={2} value={plan} onChange={(e) => setPlan(e.target.value)} placeholder="Ask if they read the proposal…" className="input resize-none" />
        </div>
        {error && <p role="alert" className="text-[13px] text-late">{error}</p>}
        <div className="sticky -bottom-4 -mx-5 -mb-4 flex gap-2 border-t border-line bg-surface px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={onClose} className="btn flex-1 sm:flex-none">Cancel</button>
          <button type="button" onClick={save} disabled={pending} className="btn btn-primary flex-1">
            {pending ? "Saving…" : "Plan it"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="label flex w-full justify-between gap-2">
        {label}
        {hint && <span className="num font-normal text-muted">{hint}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

/** One-tap choices as radio chips: big enough for a thumb, keyboard-friendly as a radio group. */
function Chips({ name, value, onChange, options }: { name: string; value: string | null; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([v, label]) => (
        <label
          key={v}
          className="relative inline-flex min-h-10 cursor-pointer items-center rounded-full border border-line-strong bg-surface px-3.5 text-[14px] font-medium transition-[background-color,border-color,color,scale] duration-150 select-none active:scale-95 has-checked:border-primary has-checked:bg-primary has-checked:text-on-primary has-focus-visible:ring-[3px] has-focus-visible:ring-primary/30 motion-reduce:active:scale-100"
        >
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="sr-only" />
          {label}
        </label>
      ))}
    </div>
  );
}
