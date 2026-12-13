"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BuddyCard } from "./buddy-card";
import { buddyGoHome } from "@/lib/face";
import { daysTogether, levelFor, LEVELS } from "@/lib/buddy/friendship";
import { t } from "@/lib/i18n";
import {
  getDock,
  getMissed,
  getMood,
  getProfile,
  getServerDock,
  getServerMood,
  getServerNull,
  getServerProfile,
  isAway,
  isAwayServer,
  registerSpot,
  subscribeBuddy,
} from "./registry";

export const DOCK_CLICK_EVENT = "alios:buddy-dock-click";
export const REPLAY_EVENT = "alios:buddy-replay";

/** How far along the friendship is toward the next level, 0..1. */
function progress(metAt: string) {
  const days = daysTogether(new Date(metAt), new Date());
  const level = LEVELS.find((l) => l.level === levelFor(days))!;
  const next = LEVELS.find((l) => l.day > days);
  return { days, level, share: next ? Math.min(1, (days - level.day) / (next.day - level.day)) : 1 };
}

/**
 * Away: call it back. A thought you missed: replay it. Otherwise: open its card,
 * or close it when it was open. (A pointer press outside the card already closes
 * it before the click lands, so `wasOpen` is read at that press.)
 */
function openDock(card: HTMLDivElement | null, wasOpen: boolean) {
  if (wasOpen) {
    if (card?.matches(":popover-open")) card.hidePopover();
    return;
  }
  if (isAway()) return void buddyGoHome();
  if (getMissed()) return void window.dispatchEvent(new Event(REPLAY_EVENT));
  card?.showPopover();
}

/**
 * The buddy's home: a charging dock. The seat is where it sits; the ring on the
 * base fills with your friendship; a yellow dot means a thought you missed.
 * Away, a dashed outline stays and an arrow points to where it went. Click it
 * (or the buddy sitting on it) to replay a missed thought or open its card.
 */
export function BuddyBed({ variant = "sidebar" }: { variant?: "sidebar" | "phone" }) {
  const seat = useRef<HTMLSpanElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const mood = useSyncExternalStore(subscribeBuddy, getMood, getServerMood);
  const away = useSyncExternalStore(subscribeBuddy, isAway, isAwayServer);
  const dock = useSyncExternalStore(subscribeBuddy, getDock, getServerDock);
  const missed = useSyncExternalStore(subscribeBuddy, getMissed, getServerNull);
  const profile = useSyncExternalStore(subscribeBuddy, getProfile, getServerProfile);
  const id = variant === "phone" ? "home-phone" : "home";
  useEffect(() => (seat.current ? registerSpot(id, seat.current) : undefined), [id]);

  // Charging: how long it has been dozing (the clock ticks while it does).
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (mood.key !== "dozing") return;
    const tickNow = () => setNow(Date.now());
    const first = window.setTimeout(tickNow, 0);
    const i = window.setInterval(tickNow, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(i);
    };
  }, [mood.key]);

  // Was the card open when this press started? Read before the popover's own light dismiss closes it.
  const cardWasOpen = useRef(false);
  useEffect(() => {
    const onDown = () => {
      cardWasOpen.current = !!card.current?.matches(":popover-open");
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);

  // The buddy sits on the dock above everything, so a click on it arrives as an event.
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<{ id: string }>).detail?.id === id) openDock(card.current, cardWasOpen.current);
    };
    window.addEventListener(DOCK_CLICK_EVENT, on);
    return () => window.removeEventListener(DOCK_CLICK_EVENT, on);
  }, [id]);

  const p = profile ? progress(profile.metAt) : null;
  const charging = mood.key === "dozing";
  const minutes = now > mood.since ? Math.max(1, Math.round((now - mood.since) / 60_000)) : 1;
  const time = minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} m` : `${minutes} m`;
  const line = missed
    ? t("buddy.dock.missed")
    : away
      ? t("buddy.dock.away", { place: mood.key === "visiting" ? mood.place : t("buddy.place.field") })
      : charging
        ? t("buddy.dock.charging", { time })
        : dock.hover
          ? t("buddy.dock.hover")
          : mood.key === "visiting"
            ? t("buddy.mood.visiting", { place: mood.place })
            : t(`buddy.mood.${mood.key}`);

  const cls = [
    "buddy-dock",
    variant === "phone" ? "is-phone" : "",
    away ? "is-away" : "",
    charging && !away ? "is-charging" : "",
    dock.hover ? "is-hover" : "",
    missed ? "has-missed" : "",
    dock.levelUp ? "is-levelup" : "",
  ].join(" ");
  const arc = dock.levelUp ? 100 : Math.max(4, Math.round((p?.share ?? 0) * 100));

  const button = (
    <button
      type="button"
      // A keyboard click has no press first (detail 0), and nothing light-dismissed the card.
      onClick={(e) => openDock(card.current, e.detail === 0 ? !!card.current?.matches(":popover-open") : cardWasOpen.current)}
      onKeyDown={(e) => {
        if (e.key === "Escape") buddyGoHome();
      }}
      aria-label={`${profile ? t("buddy.labelNamed", { name: profile.name }) : t("buddy.label")}: ${line}`}
      title={away ? t("buddy.callBack") : undefined}
      className={cls}
    >
      <span className="buddy-dock-pad" aria-hidden="true">
        {variant === "sidebar" ? (
          <>
            <span className="buddy-dock-glow" />
            <svg className="buddy-dock-base" viewBox="0 0 76 26">
              <ellipse className="b-plate" cx="38" cy="15" rx="36" ry="10" />
              <ellipse className="b-track" cx="38" cy="13" rx="28" ry="6.5" />
              <ellipse className="b-arc" cx="38" cy="13" rx="28" ry="6.5" pathLength={100} strokeDasharray={`${arc} 100`} transform="rotate(180 38 13)" />
            </svg>
            <span key={dock.landed} className={`buddy-dock-ripple ${dock.landed ? "is-on" : ""}`} />
          </>
        ) : null}
        <span ref={seat} className="buddy-seat" />
        <span className="buddy-dock-ghost" />
        {variant === "sidebar" ? (
          <span className="buddy-dock-arrow" style={{ ["--dir" as string]: `${Math.round(dock.dir ?? -45)}deg` }}>
            <svg viewBox="0 0 24 24">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </span>
        ) : null}
        {variant === "sidebar" && p ? <span className="buddy-dock-badge">{t("buddy.dock.level", { n: p.level.level })}</span> : null}
        <span className="buddy-dock-dot" />
      </span>
      {variant === "sidebar" ? (
        <span className="buddy-dock-text rail:hidden">
          <b>{p ? t("buddy.dock.status", { name: profile!.name, days: p.days }) : t("buddy.card.title")}</b>
          <span>{line}</span>
        </span>
      ) : null}
    </button>
  );
  return (
    <div className={variant === "phone" ? "shrink-0" : "px-1 pt-2 pb-1 rail:px-0"}>
      {button}
      <BuddyCard cardRef={card} variant={variant} />
    </div>
  );
}
