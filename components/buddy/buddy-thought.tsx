"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { t } from "@/lib/i18n";
import { getServerNull, getThought, setThought, subscribeBuddy, type Thought } from "./registry";

export const THOUGHT_DONE_EVENT = "alios:buddy-thought-done";

const ICON: Record<Thought["kind"], string> = {
  win: "M12 3l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.3 6.8 19.1l1-5.8L3.5 9.2l5.9-.8z",
  reaction: "M12 8v5m0 3.5v.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  nudge: "M10 5a2 2 0 1 1 4 0 7 7 0 0 1 4 6v3a4 4 0 0 0 2 3H4a4 4 0 0 0 2-3v-3a7 7 0 0 1 4-6M9 17v1a3 3 0 0 0 6 0v-1",
  mood: "M12 3c.1 0 .3 0 .4 0a7.5 7.5 0 0 0 8.6 9.6A9 9 0 1 1 12 3z",
  friend: "M19.5 12.6 12 20l-7.5-7.4A5 5 0 1 1 12 6a5 5 0 1 1 7.5 6.6z",
  tip: "M9 16a5 5 0 1 1 6 0c-.6.5-1 1.2-1 2v1h-4v-1c0-.8-.4-1.5-1-2zM10 21h4",
};

type Phase = "dots" | "type" | "hold" | "erase";

/**
 * The buddy's thought: an indigo popup that grows out of its head, types itself
 * with the yellow cursor, offers an action, counts down (paused while you
 * hover or focus it), then erases itself and shrinks back. Top layer, like the buddy.
 */
export function BuddyThought() {
  const thought = useSyncExternalStore(subscribeBuddy, getThought, getServerNull);
  if (!thought) return null;
  return <ThoughtCard key={thought.id} thought={thought} />;
}

function ThoughtCard({ thought }: { thought: Thought }) {
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [phase, setPhase] = useState<Phase>(reduce ? "hold" : "dots");
  const [shown, setShown] = useState(reduce ? thought.text.length : 0);
  const [paused, setPaused] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number; below: boolean; tail: number } | null>(null);
  const life = 4500 + thought.text.length * 45;

  // Where: above its head, or below when it sits near the top of the screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      if (!el.matches(":popover-open")) el.showPopover();
    } catch {}
    const { x, y, size } = thought.anchor;
    // Fixed width, and it grows upward from its tail (CSS), so typing never makes it jump.
    const w = el.offsetWidth;
    const below = y - 130 < 8;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, x + size / 2 - 22));
    const top = below ? y + size + 12 : y - 12;
    setPlace({ left, top, below, tail: Math.max(14, Math.min(w - 18, x + size / 2 - left)) });
  }, [thought.anchor]);

  // dots → type → hold → erase → gone
  useEffect(() => {
    if (phase === "dots") {
      const id = window.setTimeout(() => setPhase("type"), 650);
      return () => clearTimeout(id);
    }
    if (phase === "type") {
      const ch = thought.text[shown];
      const id = window.setTimeout(
        () => {
          setShown(shown + 1);
          if (shown + 1 >= thought.text.length) setPhase("hold");
        },
        ch === " " ? 65 : 30 + Math.random() * 28,
      );
      return () => clearTimeout(id);
    }
    if (phase === "erase") {
      if (shown <= 0 || reduce) {
        const id = window.setTimeout(() => {
          setThought(null);
          window.dispatchEvent(new Event(THOUGHT_DONE_EVENT));
        }, reduce ? 0 : 260);
        return () => clearTimeout(id);
      }
      const id = window.setTimeout(() => setShown((n) => Math.max(0, n - 2)), 12);
      return () => clearTimeout(id);
    }
  }, [phase, shown, thought.text, reduce]);

  // The countdown: pauses while you hover or focus it.
  const left = useRef(life);
  useEffect(() => {
    if (phase !== "hold" || paused) return;
    const start = Date.now();
    const id = window.setTimeout(() => setPhase("erase"), left.current);
    return () => {
      clearTimeout(id);
      left.current = Math.max(800, left.current - (Date.now() - start));
    };
  }, [phase, paused]);

  const close = () => setPhase("erase");
  const act = (a: Thought["actions"][number]) => {
    if (a.href) router.push(a.href);
    if (a.event) window.dispatchEvent(new Event(a.event));
    close();
  };

  return (
    <div
      ref={ref}
      popover="manual"
      className={`buddy-thought ${place?.below ? "is-below" : ""} ${phase === "erase" && (shown <= 0 || reduce) ? "is-leaving" : ""}`}
      style={{ left: place?.left ?? -9999, top: place?.top ?? -9999, ["--tail" as string]: `${place?.tail ?? 20}px` }}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      <div className="buddy-thought-kind">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={ICON[thought.kind]} />
        </svg>
        <span>{t(`buddy.thought.kind.${thought.kind}`)}</span>
        <button type="button" className="buddy-thought-x" aria-label={t("buddy.thought.close")} onClick={close}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      <p className="buddy-thought-text" aria-hidden="true">
        {phase === "dots" ? (
          <span className="buddy-thought-dots">
            <i />
            <i />
            <i />
          </span>
        ) : (
          <>
            {thought.text.slice(0, shown)}
            {phase !== "hold" || !thought.actions.length ? <span className="buddy-thought-caret" /> : null}
          </>
        )}
      </p>
      <span className="sr-only" role="status">
        {thought.text}
      </span>
      {thought.actions.length ? (
        <div className={`buddy-thought-acts ${phase === "hold" ? "is-on" : ""}`}>
          {thought.actions.map((a, i) => (
            <button key={a.label} type="button" className={i === 0 ? "is-primary" : ""} onClick={() => act(a)} tabIndex={phase === "hold" ? 0 : -1}>
              {a.label}
            </button>
          ))}
        </div>
      ) : null}
      <span className="buddy-thought-life" aria-hidden="true">
        <i className={phase === "hold" ? "is-running" : ""} style={{ animationDuration: `${life}ms`, animationPlayState: paused ? "paused" : "running" }} />
      </span>
    </div>
  );
}
