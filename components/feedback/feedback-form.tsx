"use client";

import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { Angry, Bug, CheckCircle2, Frown, Laugh, Lightbulb, Meh, MessageCircle, MessageSquareHeart, Smile } from "lucide-react";
import { sendFeedbackAction } from "@/app/actions/feedback";
import { useToast } from "@/components/ui/toaster";
import { t } from "@/lib/i18n";

// Feedback (2026-12-07): the card Oli hands over in its "feedback" scene, and
// the same card from the profile menu (components/buddy/scene). From Oli it
// leads with a 5-face score and unfolds the rest once one is picked; from the
// menu the kinds come first and the score is optional. Collect-only: the
// service's admins read it at /admin/feedback.

export const FEEDBACK_EVENT = "alios:feedback";

/** Opens the feedback card from Oli's dock (the profile menu). */
export function openFeedback() {
  window.dispatchEvent(new Event(FEEDBACK_EVENT));
}

type Kind = "idea" | "problem" | "other";

const FACES = [
  { score: 1, Icon: Angry, label: "feedback.score1" },
  { score: 2, Icon: Frown, label: "feedback.score2" },
  { score: 3, Icon: Meh, label: "feedback.score3" },
  { score: 4, Icon: Smile, label: "feedback.score4" },
  { score: 5, Icon: Laugh, label: "feedback.score5" },
] as const;

const KINDS = [
  { kind: "idea", Icon: Lightbulb, label: "feedback.kindIdea", field: "feedback.fieldIdea", hint: "feedback.hintIdea" },
  { kind: "problem", Icon: Bug, label: "feedback.kindProblem", field: "feedback.fieldProblem", hint: "feedback.hintProblem" },
  { kind: "other", Icon: MessageCircle, label: "feedback.kindOther", field: "feedback.fieldOther", hint: "feedback.hintOther" },
] as const;

const MAX = 2000;
const THANKS_FOR = 1800;

/** Where and on what it was sent: the path only (a query string can carry a token). */
function context() {
  return {
    path: window.location.pathname,
    userAgent: navigator.userAgent,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    locale: navigator.language,
  };
}

/** Arrow keys move a radio group's choice, as a native radio group would. */
function arrows<T>(e: KeyboardEvent<HTMLElement>, items: readonly T[], current: number, pick: (item: T, i: number) => void) {
  const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
  if (!step) return;
  e.preventDefault();
  const i = (Math.max(current, 0) + step + items.length) % items.length;
  pick(items[i], i);
  (e.currentTarget.querySelectorAll<HTMLElement>("[role='radio']")[i] as HTMLElement | undefined)?.focus();
}

export function FeedbackForm({ source, onSent }: { source: "oli" | "menu"; onSent: () => void }) {
  const toast = useToast();
  const id = useId();
  const [score, setScore] = useState<number | null>(null);
  const [kind, setKind] = useState<Kind>("idea");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  const later = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(later.current), []);

  const fromOli = source === "oli";
  // From Oli, the rest unfolds once a face is picked; from the menu it's there at once.
  const open = !fromOli || score !== null;
  const text = body.trim();
  const canSend = !!text || score !== null;
  const k = KINDS.find((x) => x.kind === kind)!;

  const send = () => {
    if (!canSend || pending) return;
    setError(null);
    start(async () => {
      const r = await sendFeedbackAction({ kind: text ? kind : "score", score, body: text || null, source, context: context() }).catch(() => null);
      if (!r?.ok) {
        setError(t(r?.error === "tooMany" ? "feedback.tooMany" : r?.error === "tooLong" ? "feedback.tooLong" : "feedback.failed"));
        return;
      }
      setSent(true);
      toast({ title: t("feedback.sentToast") });
      later.current = window.setTimeout(onSent, THANKS_FOR);
    });
  };

  if (sent) {
    return (
      <div className="mt-3 flex items-start gap-3" role="status">
        <CheckCircle2 size={22} aria-hidden className="mt-0.5 shrink-0 text-good" />
        <div>
          <h2 id="scene-title" className="font-display text-[17px] leading-snug font-semibold text-ink">
            {t("feedback.thanksTitle")}
          </h2>
          <p id="scene-body" className="mt-1 text-[13.5px] leading-relaxed text-muted">
            {t("feedback.thanksBody")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <form
      className="mt-3"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <div className="flex items-start gap-3 pe-6">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-primary">
          <MessageSquareHeart size={19} />
        </span>
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold tracking-wide text-primary uppercase">{t(fromOli ? "feedback.eyebrowOli" : "feedback.eyebrowMenu")}</p>
          <h2 id="scene-title" className="mt-0.5 font-display text-[17px] leading-snug font-semibold text-ink">
            {t(fromOli ? "feedback.titleOli" : "feedback.titleMenu")}
          </h2>
          <p id="scene-body" className="mt-1 text-[13.5px] leading-relaxed text-muted">
            {t(fromOli ? "feedback.bodyOli" : "feedback.bodyMenu")}
          </p>
        </div>
      </div>

      {/* The score: five faces, one choice. */}
      <div className="mt-3">
        <p id={`${id}-score`} className="label">
          {t(fromOli ? "feedback.scoreLabel" : "feedback.scoreLabelOptional")}
        </p>
        <div
          role="radiogroup"
          aria-labelledby={`${id}-score`}
          className="mt-1.5 grid grid-cols-5 gap-1.5"
          onKeyDown={(e) =>
            arrows(
              e,
              FACES,
              FACES.findIndex((f) => f.score === score),
              (f) => setScore(f.score),
            )
          }
        >
          {FACES.map(({ score: s, Icon, label }, i) => {
            const on = score === s;
            return (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={t(label)}
                title={t(label)}
                tabIndex={on || (score === null && i === 0) ? 0 : -1}
                onClick={() => setScore(on && !fromOli ? null : s)}
                className={`feedback-face${on ? " is-on" : ""}`}
              >
                <Icon size={24} aria-hidden strokeWidth={on ? 2.25 : 1.75} />
              </button>
            );
          })}
        </div>
      </div>

      {open && (
        <div className="feedback-more mt-3 space-y-3">
          <div>
            <p id={`${id}-kind`} className="label">
              {t("feedback.kindLabel")}
            </p>
            <div
              role="radiogroup"
              aria-labelledby={`${id}-kind`}
              className="mt-1.5 grid grid-cols-3 gap-1.5"
              onKeyDown={(e) =>
                arrows(
                  e,
                  KINDS,
                  KINDS.findIndex((x) => x.kind === kind),
                  (x) => setKind(x.kind),
                )
              }
            >
              {KINDS.map(({ kind: value, Icon, label }) => {
                const on = kind === value;
                return (
                  <button key={value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => setKind(value)} className={`feedback-kind${on ? " is-on" : ""}`}>
                    <Icon size={16} aria-hidden />
                    {t(label)}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-body`} className="label">
              {t(k.field)}
            </label>
            <textarea
              id={`${id}-body`}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              maxLength={MAX}
              rows={3}
              placeholder={t(k.hint)}
              aria-describedby={kind === "problem" ? `${id}-sent-with` : undefined}
              className="input min-h-20 resize-y"
            />
            {kind === "problem" && (
              <p id={`${id}-sent-with`} className="text-[12px] text-muted">
                {t("feedback.sentWith")}
              </p>
            )}
            {body.length > MAX - 200 && <p className="num text-end text-[12px] text-muted">{t("feedback.left", { n: MAX - body.length })}</p>}
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-[13px] text-late">
          {error}
        </p>
      )}
      {open && (
        <button type="submit" disabled={!canSend || pending} className="btn btn-primary btn-sm mt-3 w-full justify-center">
          {pending ? t("feedback.sending") : t("feedback.send")}
        </button>
      )}
    </form>
  );
}
