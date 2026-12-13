"use client";

import { useRef, useState, useSyncExternalStore, useTransition, type RefObject } from "react";
import { renameBuddy, setBuddyCalm } from "@/app/actions/buddy";
import { buddyGoHome } from "@/lib/face";
import { daysTogether, levelFor, LEVELS } from "@/lib/buddy/friendship";
import { BUDDY_NAME_MAX, DEFAULT_BUDDY_NAME, buddyName, cleanBuddyName } from "@/lib/buddy/name";
import { t } from "@/lib/i18n";
import { Face } from "../face";
import { BUDDY_RENAMED_EVENT, getDock, getMood, getProfile, getServerDock, getServerMood, getServerProfile, subscribeBuddy } from "./registry";

const TRICKS: { key: "blink" | "look" | "read" | "cover" | "wink" | "giggle" | "roam" | "spin" | "blush" | "chase" | "flip" | "stars"; day: number }[] = [
  { key: "blink", day: 1 },
  { key: "look", day: 1 },
  { key: "read", day: 1 },
  { key: "cover", day: 1 },
  { key: "wink", day: 7 },
  { key: "giggle", day: 7 },
  { key: "roam", day: 7 },
  { key: "spin", day: 30 },
  { key: "blush", day: 30 },
  { key: "chase", day: 30 },
  { key: "flip", day: 90 },
  { key: "stars", day: 90 },
];

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/**
 * The buddy's card: who it is to you so far. Its name (click to rename), its
 * level ring, what it remembers, its tricks, and calm mode. Opens from its dock
 * (a popover, so a click outside or Escape closes it).
 */
export function BuddyCard({ cardRef, variant }: { cardRef: RefObject<HTMLDivElement | null>; variant: "sidebar" | "phone" }) {
  const profile = useSyncExternalStore(subscribeBuddy, getProfile, getServerProfile);
  const mood = useSyncExternalStore(subscribeBuddy, getMood, getServerMood);
  const dock = useSyncExternalStore(subscribeBuddy, getDock, getServerDock);
  const [calm, setCalm] = useState<boolean | null>(null);
  if (!profile) return <div ref={cardRef} popover="auto" className="buddy-card" />;
  // The profile only exists in the browser (the engine sets it), so this never runs during the server render.
  const now = new Date();

  const days = daysTogether(new Date(profile.metAt), now);
  const level = LEVELS.find((l) => l.level === levelFor(days))!;
  const next = LEVELS.find((l) => l.day > days);
  const share = next ? Math.min(1, (days - level.day) / (next.day - level.day)) : 1;
  const isCalm = calm ?? profile.calm;
  const m = profile.memory;
  const unlocked = TRICKS.filter((tr) => days >= tr.day).length;
  const moodLine = mood.key === "visiting" ? t("buddy.mood.visiting", { place: mood.place }) : t(`buddy.mood.${mood.key}`);
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  const toggleCalm = (on: boolean) => {
    setCalm(on);
    window.dispatchEvent(new CustomEvent("alios:buddy-calm", { detail: { on } }));
    void setBuddyCalm(on).catch(() => {});
  };

  // The ring around its face: progress toward the next level.
  const R = 33;
  const C = 2 * Math.PI * R;

  return (
    <div ref={cardRef} popover="auto" className={`buddy-card ${variant === "phone" ? "is-phone" : ""}`} aria-label={t("buddy.card.title")}>
      {variant === "phone" && <SheetHandle />}
      <div className="flex items-center gap-3.5">
        <div className="relative grid size-[76px] shrink-0 place-items-center">
          <svg viewBox="0 0 76 76" className="absolute inset-0 -rotate-90" aria-hidden="true">
            <circle cx="38" cy="38" r={R} fill="none" stroke="var(--tint)" strokeWidth="5" />
            <circle cx="38" cy="38" r={R} fill="none" stroke="var(--primary)" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${Math.max(0.04, share) * C} ${C}`} />
          </svg>
          <Face size={48} />
          <span className="buddy-card-level">{t("buddy.dock.level", { n: level.level })}</span>
        </div>
        <div className="min-w-0 flex-1">
          <BuddyName name={profile.name} />
          <p className="text-[13px] text-muted">
            {t(`buddy.settings.levels.${level.key}`)} · {t("buddy.card.day", { days: String(days) })}
          </p>
          <p className="mt-1 truncate text-[13px]">{moodLine}</p>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-2">
        <div className="buddy-card-stat">
          <dt>{t("buddy.card.stats.days")}</dt>
          <dd>{days}</dd>
        </div>
        <div className="buddy-card-stat">
          <dt>{t("buddy.card.stats.tricks")}</dt>
          <dd>
            {t("buddy.card.stats.ofTotal", { n: unlocked, total: TRICKS.length })}
          </dd>
        </div>
        <div className="buddy-card-stat">
          <dt>{t("buddy.card.stats.bestWin")}</dt>
          <dd className={m.bestWin ? "" : "text-faint"}>{m.bestWin ? m.bestWin.toLocaleString() : t("buddy.card.stats.notYet")}</dd>
        </div>
      </dl>

      <div className="mt-3 rounded-xl bg-tint px-3 py-2.5">
        <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
          <span className="font-medium">{next ? t("buddy.card.next", { days: String(next.day - days), level: t(`buddy.settings.levels.${next.key}`) }) : t("buddy.card.maxed")}</span>
          <span className="text-muted">{Math.round(share * 100)}%</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface">
          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(4, Math.round(share * 100))}%` }} />
        </div>
      </div>

      <p className="mt-4 text-[12px] font-semibold tracking-wide text-faint uppercase">{t("buddy.card.remembers")}</p>
      <ul className="buddy-card-memories mt-1.5">
        <li>
          {t("buddy.card.met", { date: shortDate(profile.metAt) })}
        </li>
        {m.firstClientAt ? (
          <li>
              {t("buddy.card.firstClient", { date: shortDate(m.firstClientAt) })}
          </li>
        ) : null}
        {m.bestWin ? (
          <li>
              {t("buddy.card.bestWin", { amount: m.bestWin.toLocaleString() })}
          </li>
        ) : null}
        {m.lastGreetedOn === today ? (
          <li>
              {t("buddy.card.greeted")}
          </li>
        ) : null}
        {!m.bestWin && !m.firstClientAt ? <li className="text-muted">{t("buddy.card.nothingYet")}</li> : null}
      </ul>

      <p className="mt-4 text-[12px] font-semibold tracking-wide text-faint uppercase">{t("buddy.card.tricks")}</p>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {TRICKS.map((tr) => {
          const on = days >= tr.day;
          return (
            <li key={tr.key} className={`buddy-card-trick ${on ? "is-on" : ""}`}>
              {on ? null : (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z" />
                </svg>
              )}
              {t(`buddy.tricks.${tr.key}`)}
              {on ? "" : ` · ${t("buddy.card.lockedAt", { days: String(tr.day) })}`}
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3">
        <label htmlFor="buddy-card-calm" className="cursor-pointer">
          <span className="block text-[13.5px] font-medium">{t("buddy.settings.calm")}</span>
          <span className="block text-[12px] text-muted">{t("buddy.card.calmShort")}</span>
        </label>
        <input id="buddy-card-calm" type="checkbox" role="switch" checked={isCalm} onChange={(e) => toggleCalm(e.target.checked)} className="switch" />
      </div>
      {dock.offDock ? (
        <div className="buddy-card-away">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10z" />
            <circle cx="12" cy="11" r="2" />
          </svg>
          <p>{t("buddy.card.away", { name: profile.name })}</p>
          <button
            type="button"
            className="btn btn-sm shrink-0"
            onClick={() => {
              window.dispatchEvent(new Event("alios:buddy-forget"));
              buddyGoHome();
            }}
          >
            {t("buddy.card.callBack", { name: profile.name })}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Its name, and renaming it in place: Enter saves, Escape cancels, empty goes back to Oli. */
export function BuddyName({ name, size = "card" }: { name: string; size?: "card" | "settings" }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const saved = useRef(false);

  const save = () => {
    if (saved.current) return;
    saved.current = true;
    const next = buddyName(cleanBuddyName(value));
    setEditing(false);
    if (next === name) return;
    window.dispatchEvent(new CustomEvent(BUDDY_RENAMED_EVENT, { detail: { name: next } }));
    start(async () => {
      try {
        await renameBuddy(value);
      } catch {
        window.dispatchEvent(new CustomEvent(BUDDY_RENAMED_EVENT, { detail: { name } }));
      }
    });
  };

  if (!editing)
    return (
      <button
        type="button"
        className={`buddy-name ${size === "settings" ? "is-settings" : ""}`}
        aria-label={t("buddy.card.rename", { name })}
        onClick={() => {
          setValue(name);
          saved.current = false;
          setEditing(true);
          requestAnimationFrame(() => input.current?.select());
        }}
      >
        <span className="truncate">{name}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
        </svg>
      </button>
    );

  return (
    <form
      className="buddy-name-edit"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label htmlFor={`buddy-rename-${size === "card" ? "popover" : "settings"}`} className="sr-only">
        {t("buddy.card.nameLabel")}
      </label>
      <input
        ref={input}
        id={`buddy-rename-${size === "card" ? "popover" : "settings"}`}
        value={value}
        maxLength={BUDDY_NAME_MAX * 2}
        placeholder={DEFAULT_BUDDY_NAME}
        autoComplete="off"
        data-buddy-ignore
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            saved.current = true;
            setEditing(false);
          }
        }}
        onBlur={save}
      />
      <p className="text-[11.5px] text-muted">{t("buddy.card.nameHint", { max: BUDDY_NAME_MAX, name: DEFAULT_BUDDY_NAME })}</p>
    </form>
  );
}

/**
 * The phone sheet's handle: tap to close, or drag the sheet down and let go
 * past a short distance (or flick it) to close it; less springs back.
 */
function SheetHandle() {
  const drag = useRef<{ y: number; at: number; dy: number } | null>(null);
  const sheetOf = (el: Element) => el.closest<HTMLElement>(".buddy-card");
  const put = (el: Element, dy: number, animate: boolean) => {
    const sheet = sheetOf(el);
    if (!sheet) return;
    sheet.style.transition = animate ? "transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1)" : "none";
    sheet.style.transform = dy ? `translateY(${dy}px)` : "";
  };
  const close = (el: Element) => {
    sheetOf(el)?.hidePopover();
    put(el, 0, false);
  };
  return (
    <button
      type="button"
      className="buddy-card-handle"
      aria-label={t("buddy.card.close")}
      // A tap or a drag is handled on pointer up; this is the keyboard's Enter or Space.
      onClick={(e) => {
        if (e.detail === 0) close(e.currentTarget);
      }}
      onPointerDown={(e) => {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Not a pointer the browser tracks: the drag still works while it stays on the handle.
        }
        drag.current = { y: e.clientY, at: e.timeStamp, dy: 0 };
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        drag.current.dy = Math.max(0, e.clientY - drag.current.y);
        put(e.currentTarget, drag.current.dy, false);
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        const fast = d.dy / Math.max(1, e.timeStamp - d.at) > 0.6;
        if (d.dy < 6 || d.dy > 90 || fast) close(e.currentTarget);
        else put(e.currentTarget, 0, true);
      }}
      onPointerCancel={(e) => {
        drag.current = null;
        put(e.currentTarget, 0, true);
      }}
    />
  );
}
