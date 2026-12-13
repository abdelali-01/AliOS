"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Compass, PanelLeftDashed, Play, X } from "lucide-react";
import { t } from "@/lib/i18n";
import { buddyGoHome, buddyGoTo, faceReact } from "@/lib/face";
import { resumeIndex, type TourStop } from "@/lib/tour";
import { registerSpot } from "@/components/buddy/registry";
import { BuddySays } from "@/components/buddy/buddy-live";
import { BuddySpot } from "@/components/buddy/buddy-spot";
import { customizeSidebar } from "@/components/sidebar-customize";
import { dismissTour, finishTour, saveTourStep } from "@/app/actions/onboarding";

const TOUR_EVENT = "alios:tour";
/** This tab paused the tour: it stays paused until they resume, rather than starting again on the next page. */
const PAUSED_KEY = "alios:tour-paused";

/** Starts Oli's tour from the beginning (the setup card, the profile menu). */
export function startTour() {
  window.dispatchEvent(new Event(TOUR_EVENT));
}

type Box = { top: number; left: number; width: number; height: number };

const PAD = 8;
const POPOVER_W = 344;
const GAP = 14;

/** The first element marked for this spot that's actually laid out (the sidebar's or the phone's copy). */
function anchorFor(spot: string): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>(`[data-tour="${CSS.escape(spot)}"]`);
  for (const el of all) {
    const b = el.getBoundingClientRect();
    if (b.width > 0 && b.height > 0) return el;
  }
  return null;
}

const measure = (el: HTMLElement): Box => {
  const b = el.getBoundingClientRect();
  return { top: b.top, left: b.left, width: b.width, height: b.height };
};

/** Waits for a stop's element: pages stream in, so it may come a moment after the page does. */
function waitForAnchor(spot: string, ms: number): { promise: Promise<HTMLElement | null>; cancel: () => void } {
  let obs: MutationObserver | null = null;
  let timer = 0;
  let done = false;
  const promise = new Promise<HTMLElement | null>((resolve) => {
    const finish = (el: HTMLElement | null) => {
      if (done) return;
      done = true;
      obs?.disconnect();
      clearTimeout(timer);
      resolve(el);
    };
    const now = anchorFor(spot);
    if (now) return finish(now);
    obs = new MutationObserver(() => {
      const el = anchorFor(spot);
      if (el) finish(el);
    });
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden"] });
    timer = window.setTimeout(() => finish(anchorFor(spot)), ms);
  });
  return {
    promise,
    cancel: () => {
      done = true;
      obs?.disconnect();
      clearTimeout(timer);
    },
  };
}

/**
 * Oli's tour of the app (P8.1). It walks the pages: on each, the thing that
 * matters is lit up, Oli perches on it and a card says what it's for. Going
 * to another page on your own pauses it; it resumes where you were, even
 * another day. Arrows, Enter and Esc work from the keyboard; under reduced
 * motion nothing slides, it only fades.
 */
export function BuddyTour({ stops, auto, resumeAt, firstName, buddy }: { stops: TourStop[]; auto: boolean; resumeAt?: string; firstName: string; buddy: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [index, setIndex] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  // The element found for a stop (null box: not on screen, so the card sits centred).
  const [found, setFound] = useState<{ id: string; box: Box | null } | null>(null);
  const [wide, setWide] = useState(true);
  const dir = useRef<1 | -1>(1);
  const reached = useRef<string | undefined>(resumeAt);
  const card = useRef<HTMLDivElement>(null);
  const perch = useRef<HTMLSpanElement>(null);
  const anchor = useRef<HTMLElement | null>(null);

  const stop = index === null ? null : stops[index];
  const arrived = !!stop && pathname === stop.href;
  const ready = arrived && (!stop.spot || found?.id === stop.id);
  const box = ready && found?.id === stop?.id ? found!.box : null;

  /**
   * Shows stop i, going to its page first. On the same page the element is
   * already there: it's found and measured here, in the same render as the
   * step, so the light and the card glide straight to it with no loading.
   */
  const go = useCallback(
    (start: number) => {
      const here = window.location.pathname;
      let i = start;
      // An optional stop whose element isn't on this page (a hidden card, a phone without it): pass it now.
      while (stops[i]?.optional && stops[i].href === here && stops[i].spot && !anchorFor(stops[i].spot!)) i += dir.current;
      if (!stops[i]) i = start;
      const s = stops[i];
      if (!s) return;
      setIndex(i);
      reached.current = s.id;
      if (here !== s.href) {
        setFound(null);
        router.push(s.href);
        return;
      }
      const el = s.spot ? anchorFor(s.spot) : null;
      if (!el) return;
      anchor.current = el;
      reveal(el);
      setFound({ id: s.id, box: measure(el) });
    },
    // reveal reads only `wide`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stops, router, wide],
  );

  /** Brings the element into view; the light follows it while the page scrolls (below). */
  function reveal(el: HTMLElement) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // On phones the card is a sheet at the foot, so bring the element to the top, clear of it.
    if (!wide) el.style.scrollMarginTop = "72px";
    el.scrollIntoView({ block: wide ? "center" : "start", behavior: reduce ? "auto" : "smooth" });
  }

  const begin = useCallback(
    (at: number) => {
      sessionStorage.removeItem(PAUSED_KEY);
      dir.current = 1;
      setPaused(false);
      go(Math.min(Math.max(0, at), stops.length - 1));
    },
    [go, stops.length],
  );

  // Starting: startTour() from anywhere, ?tour=1 after setup, or by itself the first time.
  useEffect(() => {
    const on = () => begin(0);
    window.addEventListener(TOUR_EVENT, on);
    return () => window.removeEventListener(TOUR_EVENT, on);
  }, [begin]);
  const asked = params.get("tour") === "1";
  useEffect(() => {
    if (!asked && !auto) return;
    // Marked at once, so nothing else (the daily hello) brings Oli out before the tour does.
    const root = document.documentElement;
    root.dataset.touring = "";
    let fired = false;
    const tm = window.setTimeout(() => {
      fired = true;
      if (asked) {
        const url = new URL(window.location.href);
        url.searchParams.delete("tour");
        router.replace(`${url.pathname}${url.search}`, { scroll: false });
        begin(0);
      } else if (sessionStorage.getItem(PAUSED_KEY)) {
        delete root.dataset.touring;
        setPaused(true);
      } else {
        begin(resumeIndex(stops, resumeAt));
      }
    }, 600);
    return () => {
      clearTimeout(tm);
      if (!fired) delete root.dataset.touring;
    };
    // Once per page load: the tour runs itself from there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, auto]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const set = () => setWide(mq.matches);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);

  // Remember the stop, so a reload or another day resumes there.
  useEffect(() => {
    if (stop) saveTourStep(stop.id).catch(() => {});
  }, [stop]);

  // They went to another page themselves: pause, and offer to pick it up.
  useEffect(() => {
    if (index === null || pathname === stops[index].href) return;
    const tm = window.setTimeout(pause, 0);
    return () => clearTimeout(tm);
    // Only when the page changes (going to a stop's page changes it to that page).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Arrived on another page: find its element (pages stream in), bring it into view and light it.
  // (A stop on the same page was already found when stepping to it, in go().)
  const foundId = found?.id;
  useEffect(() => {
    if (!stop?.spot || !arrived || paused || foundId === stop.id) return;
    const wait = waitForAnchor(stop.spot, 5000);
    wait.promise.then((el) => {
      anchor.current = el;
      if (!el) {
        // Not on screen for them (a card they hid, a control phones don't show): move on.
        if (stop.optional) step(dir.current);
        else setFound({ id: stop.id, box: null });
        return;
      }
      reveal(el);
      setFound({ id: stop.id, box: measure(el) });
    });
    return () => wait.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop, arrived, paused, foundId]);

  // Keep the light on the element as the page scrolls or resizes.
  const lit = !!box;
  useEffect(() => {
    if (!lit || !stop) return;
    const place = () => anchor.current && setFound({ id: stop.id, box: measure(anchor.current) });
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const ro = anchor.current ? new ResizeObserver(place) : null;
    if (anchor.current) ro?.observe(anchor.current);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      ro?.disconnect();
    };
  }, [lit, stop]);

  // The hello: Oli comes off its dock into the card (the one Oli, never a second drawing).
  const hello = stop?.id === "welcome";
  useEffect(() => {
    if (!hello) return;
    const tm = window.setTimeout(() => buddyGoTo("tour-welcome", { stay: "page" }), 120);
    return () => clearTimeout(tm);
  }, [hello]);

  // Oli perches on the lit element, once per stop.
  useEffect(() => {
    if (!stop?.spot || !lit || !perch.current) return;
    const off = registerSpot(stop.spot, perch.current);
    const tm = window.setTimeout(() => buddyGoTo(stop.spot!, { stay: "page" }), 60);
    return () => {
      clearTimeout(tm);
      off();
    };
  }, [stop, lit]);

  useEffect(() => {
    if (ready) card.current?.focus({ preventScroll: true });
  }, [ready, stop]);

  // While it runs, Oli sits above the dimmed page (globals.css).
  useEffect(() => {
    if (index === null) return;
    document.documentElement.dataset.touring = "";
    return () => {
      delete document.documentElement.dataset.touring;
    };
  }, [index]);

  const end = useCallback(
    (completed: boolean) => {
      const at = reached.current ?? "";
      setIndex(null);
      setPaused(false);
      sessionStorage.removeItem(PAUSED_KEY);
      buddyGoHome();
      if (completed) {
        faceReact("won");
        finishTour().catch(() => {});
      } else dismissTour(at).catch(() => {});
      router.refresh();
    },
    [router],
  );

  function pause() {
    sessionStorage.setItem(PAUSED_KEY, "1");
    setPaused(true);
    setIndex(null);
    buddyGoHome();
  }

  function step(by: 1 | -1) {
    if (index === null) return;
    dir.current = by;
    const n = index + by;
    if (n >= stops.length) end(true);
    else go(Math.max(0, n));
  }

  const resume = () => begin(resumeIndex(stops, reached.current));

  useEffect(() => {
    if (index === null) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.("input, textarea, select, [contenteditable]");
      if (typing) return;
      if (e.key === "Escape") pause();
      else if (e.key === "ArrowRight" && ready) step(1);
      else if (e.key === "ArrowLeft" && index > 1) step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, ready]);

  if (paused) return <PausedPill onResume={resume} onEnd={() => end(false)} />;
  if (!stop) return null;

  const last = index === stops.length - 1;
  const progress = <Progress stops={stops} index={index!} />;

  // The first stop: a proper hello, centred, before anything is pointed at.
  if (stop.id === "welcome") {
    return (
      <div className="tour-scrim">
        <div ref={card} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body" className="tour-welcome">
          <h2 id="tour-title" className="sr-only">
            {t("onboarding.tour.welcome.title", { name: firstName, buddy })}
          </h2>
          <div className="buddy-meet">
            <BuddySpot id="tour-welcome" size={84} />
            <BuddySays id="tour-body" delay={350} text={t("onboarding.tour.welcome.say", { name: firstName, buddy, n: stops.length - 1 })} />
          </div>
          <div className="mt-6 flex flex-col-reverse items-stretch justify-center gap-2 sm:flex-row sm:items-center">
            <button type="button" className="btn btn-ghost" onClick={() => end(false)}>
              {t("onboarding.tour.welcome.later")}
            </button>
            <button type="button" className="btn btn-primary min-w-44 justify-center" onClick={() => step(1)}>
              <Compass size={16} aria-hidden /> {t("onboarding.tour.welcome.start")}
            </button>
          </div>
          <p className="mt-4 text-[12.5px] text-faint">{t("onboarding.tour.welcome.keys")}</p>
        </div>
      </div>
    );
  }

  const placed = place(box, wide);
  return (
    <>
      {/* The light: everything dims but the element being shown. */}
      {lit ? (
        <div
          aria-hidden
          className="tour-spot"
          style={{ top: box!.top - PAD, left: box!.left - PAD, width: box!.width + PAD * 2, height: box!.height + PAD * 2 }}
        />
      ) : (
        <div aria-hidden className="tour-dim" />
      )}
      {lit && <span ref={perch} aria-hidden className="pointer-events-none fixed z-[82] size-10" style={{ top: box!.top - 20, left: box!.left + box!.width - 28 }} />}

      <div
        ref={card}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        tabIndex={-1}
        className="tour-pop"
        data-side={placed.side}
        style={placed.style}
      >
        {placed.arrow && <span aria-hidden className="tour-arrow" style={placed.arrow} />}
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11.5px] font-bold tracking-[0.08em] text-primary uppercase">{t(stop.page)}</p>
          <button type="button" onClick={pause} className="icon-btn -mt-1 -mr-2 size-8 text-muted hover:text-ink" aria-label={t("onboarding.tour.pause")} title={t("onboarding.tour.pause")}>
            <X size={16} aria-hidden />
          </button>
        </div>
        {ready ? (
          <div key={stop.id} className="tour-text">
            <h2 id="tour-title" className="mt-1 font-display text-[18px] leading-snug font-semibold">
              {t(stop.title)}
            </h2>
            <p id="tour-body" className="mt-1.5 text-[14px] leading-relaxed text-muted">
              {t(stop.body)}
            </p>
          </div>
        ) : (
          <p id="tour-title" className="mt-2 flex items-center gap-2 text-[14px] text-muted" aria-live="polite">
            <span className="tour-loading" aria-hidden />
            {arrived ? t("onboarding.tour.finding") : t("onboarding.tour.going", { page: t(stop.page) })}
          </p>
        )}
        {progress}
        <div className="mt-4 flex items-center gap-2">
          <button type="button" onClick={() => end(false)} className="btn btn-ghost btn-sm -ml-2 text-muted">
            {t("onboarding.tour.skip")}
          </button>
          <span className="flex-1" />
          {index! > 1 && (
            <button type="button" onClick={() => step(-1)} className="btn btn-sm" aria-label={t("onboarding.tour.back")}>
              <ArrowLeft size={15} aria-hidden />
            </button>
          )}
          {last ? (
            <>
              <button type="button" onClick={() => end(true)} className="btn btn-sm">
                {t("onboarding.tour.done")}
              </button>
              <button
                type="button"
                onClick={() => {
                  end(true);
                  window.setTimeout(customizeSidebar, 150);
                }}
                className="btn btn-primary btn-sm"
              >
                <PanelLeftDashed size={15} aria-hidden /> {t("onboarding.tour.customize")}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => step(1)} className="btn btn-primary btn-sm min-w-24 justify-center" disabled={!ready}>
              {t("onboarding.tour.next")} <ArrowRight size={15} aria-hidden />
            </button>
          )}
        </div>
      </div>
    </>
  );
}

/** Where the card goes: beside the element if there's room, else above or below it; on phones, a sheet at the foot. */
function place(box: Box | null, wide: boolean): { side: string; style: React.CSSProperties; arrow?: React.CSSProperties } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!wide || !box) {
    return { side: "sheet", style: wide ? { left: "50%", top: "50%", transform: "translate(-50%, -50%)" } : { left: 12, right: 12, bottom: "calc(var(--tabs-h, 0px) + 12px)" } };
  }
  const h = 230;
  const clampTop = (y: number) => Math.min(Math.max(16, y), vh - h - 16);
  const clampLeft = (x: number) => Math.min(Math.max(16, x), vw - POPOVER_W - 16);
  const midY = box.top + box.height / 2;
  const midX = box.left + box.width / 2;
  const right = box.left + box.width + PAD + GAP;
  const left = box.left - PAD - GAP - POPOVER_W;
  if (right + POPOVER_W <= vw - 16 && box.width < vw * 0.55) {
    const top = clampTop(midY - 60);
    return { side: "right", style: { top, left: right }, arrow: { top: Math.min(Math.max(18, midY - top - 6), h - 30), left: -6 } };
  }
  if (left >= 16 && box.width < vw * 0.55) {
    const top = clampTop(midY - 60);
    return { side: "left", style: { top, left }, arrow: { top: Math.min(Math.max(18, midY - top - 6), h - 30), right: -6 } };
  }
  const below = box.top + box.height + PAD + GAP;
  if (below + h <= vh - 16) {
    const l = clampLeft(midX - POPOVER_W / 2);
    return { side: "bottom", style: { top: below, left: l }, arrow: { top: -6, left: Math.min(Math.max(20, midX - l - 6), POPOVER_W - 32) } };
  }
  const above = box.top - PAD - GAP - h;
  if (above >= 16) {
    const l = clampLeft(midX - POPOVER_W / 2);
    return { side: "top", style: { top: above, left: l } };
  }
  // A tall element filling the screen: the card sits over its lower part.
  return { side: "over", style: { left: clampLeft(midX - POPOVER_W / 2), bottom: 24 } };
}

/** One segment per page of the tour; the page you're on is lit, the ones behind you filled. */
function Progress({ stops, index }: { stops: TourStop[]; index: number }) {
  const pages: { page: string; from: number; to: number }[] = [];
  stops.forEach((s, i) => {
    if (s.id === "welcome") return;
    const lastPage = pages[pages.length - 1];
    if (lastPage && lastPage.page === s.page) lastPage.to = i;
    else pages.push({ page: s.page, from: i, to: i });
  });
  const total = stops.length - 1;
  return (
    <div className="mt-4 flex items-center gap-3">
      <ol className="flex flex-1 gap-1" aria-hidden>
        {pages.map((p) => (
          <li key={p.from} className={`h-1 flex-1 rounded-full ${index > p.to ? "bg-primary" : index >= p.from ? "bg-primary/60" : "bg-line"}`} />
        ))}
      </ol>
      <p className="num shrink-0 text-[12px] font-medium text-muted" aria-live="polite">
        {t("onboarding.tour.count", { n: index, total })}
      </p>
    </div>
  );
}

function PausedPill({ onResume, onEnd }: { onResume: () => void; onEnd: () => void }) {
  return (
    <div role="status" className="tour-paused">
      <Compass size={16} aria-hidden className="text-primary" />
      <span className="text-[13.5px] font-medium">{t("onboarding.tour.paused")}</span>
      <button type="button" className="btn btn-primary btn-sm" onClick={onResume}>
        <Play size={13} aria-hidden /> {t("onboarding.tour.resume")}
      </button>
      <button type="button" className="icon-btn size-8 text-muted hover:text-ink" onClick={onEnd} aria-label={t("onboarding.tour.end")} title={t("onboarding.tour.end")}>
        <X size={15} aria-hidden />
      </button>
    </div>
  );
}
