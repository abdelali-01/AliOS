"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { markSceneAction } from "@/app/actions/buddy";
import { buddyGoTo, faceReact, FACE_EVENT } from "@/lib/face";
import { sceneKind, type SceneOutcome } from "@/lib/buddy/scenes";
import type { SceneData } from "@/lib/scenes-context";
import { BuddySpot } from "../buddy-spot";
import { SceneCard } from "./scene-cards";
import { FEEDBACK_EVENT, FeedbackForm } from "@/components/feedback/feedback-form";
import { t } from "@/lib/i18n";

// Oli's scenes (2026-12-06, reshaped with Ali the same day): no dimming, no
// blocking. Oli hops out of its dock and a card unfolds from its corner, Oli
// perched on the card's edge as if handing it over. One scene a visit, chosen
// on the server (lib/scenes-context.ts). A celebration plays soon after the
// page settles; a suggestion waits for a win (faceReact "won") or a quiet
// moment on Home, and never while someone types, a dialog is open, the tour
// runs, or calm mode is on. The feedback card also opens on request (the
// profile menu, openFeedback): then it isn't a suggestion and nothing is noted.

const CELEBRATE_AFTER = 1500;
const AFTER_WIN = 1200;
const IDLE_ON_HOME = 6000;
const CALM_EVENT = "alios:buddy-calm";

/** Whether a card may unfold now without talking over the person. */
function quietNow(pathname: string) {
  if (pathname.startsWith("/welcome")) return false;
  if (document.documentElement.dataset.touring !== undefined) return false;
  if (document.querySelector("dialog[open], [role='dialog'][aria-modal='true']")) return false;
  const a = document.activeElement as HTMLElement | null;
  if (a && (a.matches("input, textarea, select") || a.isContentEditable)) return false;
  return true;
}

const quietly = (p: Promise<unknown>) => void p.catch(() => {});

export function SceneStage({ scene }: { scene: SceneData | null }) {
  const pathname = usePathname();
  // The scene on show is kept as it was, even if the server picks again meanwhile (a refresh).
  const [shown, setShown] = useState<SceneData | null>(null);
  const [closing, setClosing] = useState(false);
  /** Opened by the person (the profile menu), not suggested by Oli. */
  const [asked, setAsked] = useState(false);
  const askedRef = useRef(false);
  const used = useRef(false);
  const kind = scene ? sceneKind(scene.id) : null;

  const show = useCallback(() => {
    if (used.current || !scene || !quietNow(pathname)) return false;
    used.current = true;
    setShown(scene);
    return true;
  }, [pathname, scene]);

  // When to play.
  useEffect(() => {
    if (used.current || !kind) return;
    if (kind === "celebrate") {
      const tick = window.setInterval(() => show() && clearInterval(tick), CELEBRATE_AFTER);
      return () => clearInterval(tick);
    }
    let later: number | undefined;
    const onFace = (e: Event) => {
      if ((e as CustomEvent<{ kind?: string }>).detail?.kind !== "won") return;
      clearTimeout(later);
      later = window.setTimeout(show, AFTER_WIN);
    };
    // Calm mode switched on meanwhile: the waiting suggestion is dropped.
    const onCalm = (e: Event) => {
      if ((e as CustomEvent<{ on?: boolean }>).detail?.on) used.current = true;
    };
    let idle: number | undefined;
    const rest = () => {
      clearTimeout(idle);
      idle = window.setTimeout(show, IDLE_ON_HOME);
    };
    const events = ["keydown", "pointerdown", "wheel", "touchstart"] as const;
    window.addEventListener(FACE_EVENT, onFace);
    window.addEventListener(CALM_EVENT, onCalm);
    if (pathname === "/") {
      rest();
      events.forEach((ev) => window.addEventListener(ev, rest, { passive: true }));
    }
    return () => {
      window.removeEventListener(FACE_EVENT, onFace);
      window.removeEventListener(CALM_EVENT, onCalm);
      events.forEach((ev) => window.removeEventListener(ev, rest));
      clearTimeout(later);
      clearTimeout(idle);
    };
  }, [kind, pathname, show]);

  // "Send feedback" from the profile menu: the same card, now, whatever else waits.
  useEffect(() => {
    const onAsk = () => {
      used.current = true;
      askedRef.current = true;
      setClosing(false);
      setAsked(true);
      setShown({ id: "feedback" });
    };
    window.addEventListener(FEEDBACK_EVENT, onAsk);
    return () => window.removeEventListener(FEEDBACK_EVENT, onAsk);
  }, []);

  // On show: remembered (unless asked for), and Oli hops onto the card's corner.
  useEffect(() => {
    if (!shown) return;
    // While the card is out, Oli's everyday thought bubble stays away (globals.css).
    const html = document.documentElement;
    html.dataset.scene = "";
    if (!askedRef.current) quietly(markSceneAction(shown.id, "shown", shown.id === "offer" ? shown.offerId : undefined));
    const hop = window.setTimeout(() => {
      buddyGoTo("scene", { stay: "page" });
      if (sceneKind(shown.id) === "celebrate") faceReact("won", { spot: "scene" });
    }, 260);
    return () => {
      clearTimeout(hop);
      delete html.dataset.scene;
    };
  }, [shown]);

  if (!shown) return null;
  const shownKind = sceneKind(shown.id);

  /** Null: closed with nothing to remember (feedback sent: Oli asks again a month after it). */
  const close = (outcome: SceneOutcome | null) => {
    setClosing(true);
    // Celebrations were marked when shown; suggestions remember the answer.
    if (shownKind === "suggest" && outcome && outcome !== "shown" && !asked) quietly(markSceneAction(shown.id, outcome));
    window.setTimeout(() => {
      setShown(null);
      setAsked(false);
      askedRef.current = false;
    }, 220);
  };
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close("snooze");
  };

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="scene-title"
      aria-describedby="scene-body"
      data-no-pull
      className={`scene-card${closing ? " is-closing" : ""}`}
      onKeyDown={onKey}
    >
      <span className="scene-spot">
        <BuddySpot id="scene" size={56} />
      </span>
      <button type="button" className="scene-x" aria-label={t("scenes.notNow")} onClick={() => close("snooze")}>
        <X size={16} aria-hidden />
      </button>
      {shown.id === "feedback" ? <FeedbackForm key={asked ? "menu" : "oli"} source={asked ? "menu" : "oli"} onSent={() => close(null)} /> : <SceneCard scene={shown} onDone={() => close("done")} />}
      {!asked && (
      <div className="mt-3 flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
        {shownKind === "suggest" ? (
          <>
            <button type="button" className="me-auto text-[12.5px] text-faint hover:text-muted" onClick={() => close("never")}>
              {t("scenes.never")}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => close("snooze")}>
              {t("scenes.notNow")}
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => close("done")}>
            {t("scenes.gotIt")}
          </button>
        )}
      </div>
      )}
    </section>
  );
}
