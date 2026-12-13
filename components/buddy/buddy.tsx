"use client";

import { useEffect, useRef } from "react";
import { BuddyFace, type ExtraKind, type EyeKind, type MouthKind } from "./buddy-face";
import { getDock, getHome, getMissed, getSpot, getThought, setAway, setDock, setMissed, setMood, setProfile, setThought, subscribeBuddy, BUDDY_RENAMED_EVENT, type MoodKey, type Thought, type ThoughtAction } from "./registry";
import { BuddyThought, THOUGHT_DONE_EVENT } from "./buddy-thought";
import { DOCK_CLICK_EVENT, REPLAY_EVENT } from "./buddy-bed";
import { LINES, canThink, emptyLog, pickLine, record, rollDay, type ThoughtKey, type ThoughtKind, type ThoughtLog } from "@/lib/buddy/thoughts";
import { BUDDY_GO_EVENT, FACE_EVENT, buddyPrivacy, faceSnapshot, resolveLasting, subscribeFace, type FaceReaction, type ReactionDetail } from "@/lib/face";
import { CATALOGUE, pickVariant, type Moment } from "@/lib/buddy/variety";
import { daysTogether, levelFor, LEVELS, type Level } from "@/lib/buddy/friendship";
import { flavour, reactionSize } from "@/lib/buddy/context";
import { createBudget, rareRoll } from "@/lib/buddy/budget";
import { isSensitiveField } from "@/lib/buddy/sensitive";
import { clampSpot } from "@/lib/buddy/spot";
import { buddyNudges, rememberBuddy } from "@/app/actions/buddy";
import { buddyName } from "@/lib/buddy/name";
import { t, type Vars } from "@/lib/i18n";
import type { BuddyMemory } from "@/lib/db/schema";

export const BUDDY_CALM_EVENT = "alios:buddy-calm";
export const BUDDY_GREET_EVENT = "alios:buddy-greet";
const FAV_KEY = "alios-buddy-spot";
const LOG_KEY = "alios-buddy-thoughts";
/** How far its eyes may move inside the 256-unit face. */
const GAZE_X = 14;
const GAZE_Y = 12;
const LEVEL_KEY = "alios-buddy-level";

const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
  del(k: string) {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};

type Rect = { x: number; y: number; size: number };
type Stay = number | "page" | "session";

/**
 * The AliOS buddy: one character in a fixed layer above the app. It sleeps in
 * its bed (components/buddy/buddy-bed.tsx), travels to spots (buddy-spot.tsx)
 * when something happens, sits on the field you type in, covers its eyes for
 * secrets, and never repeats itself.
 */
export function Buddy({ settings }: { settings: { metAt: string; calm: boolean; memory: BuddyMemory; name: string | null } }) {
  const root = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current!;
    const body = bodyRef.current!;
    const svg = el.querySelector<SVGSVGElement>(".buddy-face")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let calm = settings.calm;
    const known = { ...settings.memory };
    let name = buddyName(settings.name);
    const share = () => setProfile({ name, metAt: settings.metAt, calm, memory: { ...known } });
    share();
    const level: Level = levelFor(daysTogether(new Date(settings.metAt), new Date()));
    const memory = new Map<string, string>();
    const budget = createBudget();
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
      return id;
    };

    let pos = { x: -200, y: -200 };
    let size = 56;
    let at: string | null = null; // spot id, "field", "fav", or null (home)
    let atField: HTMLElement | null = null;
    let stayTimer = 0;
    let busyUntil = 0; // a reaction is playing
    let typingUntil = 0;
    let dragging = false;
    let offline = !navigator.onLine;
    let lastActive = Date.now();
    let idleStage = 0;
    let chaseUntil = 0;
    let lastPeek = 0;
    let privacyHeld = false;
    let privacyField: Element | null = null;
    let move = 0; // the newest hop wins; older hops' callbacks see a stale token and stop
    let fav = (() => {
      try {
        return JSON.parse(store.get(FAV_KEY) ?? "null") as { x: number; y: number } | null;
      } catch {
        return null;
      }
    })();

    const still = () => reduce.matches || calm;
    const now = () => Date.now();

    // ---------- drawing ----------
    function face(eyes: EyeKind = "open", mouth: MouthKind = "smile", extra: ExtraKind = "none", lid = 1) {
      svg.dataset.eyes = eyes;
      svg.dataset.mouth = mouth;
      svg.dataset.extra = extra;
      svg.style.setProperty("--lid", String(lid));
    }
    /** Where its eyes point. Kept inside the face whatever asks (a glance can never push them off the tile). */
    function look(x: number, y: number) {
      const cx = Math.max(-GAZE_X, Math.min(GAZE_X, x || 0));
      const cy = Math.max(-GAZE_Y, Math.min(GAZE_Y, y || 0));
      svg.style.setProperty("--gx", `${Math.round(cx * 10) / 10}px`);
      svg.style.setProperty("--gy", `${Math.round(cy * 10) / 10}px`);
    }
    function anim(name: string) {
      if (still()) return;
      body.className = "buddy-body";
      void body.offsetWidth;
      body.className = `buddy-body b-${name}`;
    }
    function spark(n: number, colors = ["#FFD23F"]) {
      if (still()) return;
      const s = document.createElement("div");
      s.className = "buddy-spark";
      s.style.left = `${pos.x + size / 2}px`;
      s.style.top = `${pos.y + size / 2}px`;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const d = size * 0.9 + (i % 4) * 8;
        const p = document.createElement("i");
        p.style.setProperty("--x", `calc(-50% + ${Math.round(Math.cos(a) * d)}px)`);
        p.style.setProperty("--y", `calc(-50% + ${Math.round(Math.sin(a) * d)}px)`);
        p.style.setProperty("--r", `${i * 47}deg`);
        p.style.background = colors[i % colors.length];
        s.appendChild(p);
      }
      document.body.appendChild(s);
      later(() => s.remove(), 1000);
    }

    // ---------- where it is ----------
    function onFrame(target: Element | null) {
      return !!target?.closest("aside, .bg-frame, .bg-frame-admin");
    }
    function setRect(r: Rect, target: Element | null) {
      pos = { x: r.x, y: r.y };
      size = r.size;
      el.style.width = el.style.height = `${r.size}px`;
      el.style.transform = `translate(${r.x}px, ${r.y}px)`;
      el.dataset.tone = onFrame(target) ? "brand" : "color";
      // Only in its bed (or favourite spot) can you touch it; perched elsewhere it never blocks a click.
      el.classList.toggle("is-home", at === null || at === "fav");
      // Anywhere but its dock (visiting, on a field, or a spot you dragged it to): the card offers to bring it back.
      setDock({ offDock: at !== null });
      // The dock's arrow points from the seat toward where it went.
      const home = at !== null && at !== "fav" ? getHome() : null;
      if (home) {
        const b = home.getBoundingClientRect();
        setDock({ dir: Math.round((Math.atan2(r.y + r.size / 2 - (b.top + b.height / 2), r.x + r.size / 2 - (b.left + b.width / 2)) * 180) / Math.PI) });
      }
      // A thought it's writing follows it.
      const th = getThought();
      if (th && (th.anchor.x !== r.x || th.anchor.y !== r.y || th.anchor.size !== r.size)) setThought({ ...th, anchor: { x: r.x, y: r.y, size: r.size } });
    }
    function rectOf(target: Element): Rect {
      const b = target.getBoundingClientRect();
      const s = Math.round(Math.min(b.width, b.height)) || 48;
      return { x: b.left, y: b.top, size: s };
    }
    function homeRect(): { r: Rect; target: Element | null } | null {
      if (fav && window.innerWidth >= 768) {
        const p = clampSpot(fav, 56, window.innerWidth, window.innerHeight);
        return { r: { ...p, size: 56 }, target: document.elementFromPoint(p.x + 28, p.y + 28) };
      }
      const home = getHome();
      return home ? { r: rectOf(home), target: home } : null;
    }
    function travel(r: Rect, target: Element | null): Promise<boolean> {
      const my = ++move;
      el.getAnimations().forEach((a) => a.cancel());
      const from = { ...pos };
      const fromSize = size;
      if (still() || from.x < -100) {
        setRect(r, target);
        return Promise.resolve(true);
      }
      const mid = { x: (from.x + r.x) / 2, y: Math.min(from.y, r.y) - 110 };
      const sx = r.size / fromSize;
      el.style.width = el.style.height = `${fromSize}px`;
      // Never flies to a secret with its eyes open.
      if (lasting() === "privacy") face("closed", "tiny", "hands");
      else {
        face("open", "o", "none", 1.1);
        look(Math.sign(r.x - from.x) * 10, -6);
      }
      const k = (x: number, y: number, s = 1, extra = "") => ({ transform: `translate(${x}px, ${y}px) scale(${s})${extra}` });
      const a = el.animate(
        [
          k(from.x, from.y),
          { ...k(from.x, from.y + 5), transform: `translate(${from.x}px, ${from.y + 5}px) scale(1.12, 0.86)`, offset: 0.12 },
          { transform: `translate(${mid.x}px, ${mid.y}px) scale(${(1 + sx) / 2}) rotate(${r.x > from.x ? 8 : -8}deg)`, offset: 0.55 },
          { transform: `translate(${r.x}px, ${r.y + 5}px) scale(${sx * 1.12}, ${sx * 0.86})`, offset: 0.88 },
          k(r.x, r.y, sx),
        ],
        { duration: 600, easing: "cubic-bezier(.3,.7,.4,1)" },
      );
      later(() => (el.dataset.tone = onFrame(target) ? "brand" : "color"), 270);
      return a.finished.then(
        () => {
          if (my !== move) return false;
          setRect(r, target);
          look(0, 0);
          return true;
        },
        () => {
          if (my === move) setRect(r, target);
          return my === move;
        },
      );
    }

    // ---------- resting look ----------
    function lasting() {
      const s = faceSnapshot();
      return resolveLasting({ offline, privacy: s.privacy > 0, concernedUntil: s.concerned ? 1 : 0, focus: s.focus > 0, sleep: s.sleep > 0, now: 0 });
    }
    function mood(key: MoodKey, place = "") {
      setMood(key, place);
    }
    function rest() {
      if (now() < busyUntil) return;
      const l = lasting();
      el.classList.toggle("is-breathing", at === "focus-stage" && (l === "focus" || l === "idle") && !still());
      el.classList.toggle("is-dim", l === "offline");
      if (l === "offline") return face("dots", "flat"), mood("offline");
      if (l === "privacy") return face("closed", "tiny", "hands"), look(10, 0), mood("notLooking");
      if (l === "concerned") return face("open", "wavy", "none", 0.75), mood("worried");
      if (l === "focus") return face("open", "flat", "none", 0.4), mood("focusing");
      if (l === "sleep" || idleStage >= 3) return face("closed", "smile", "zz"), mood("dozing");
      if (idleStage === 2) return face("open", "flat", "none", 0.5), look(-10, 8), mood("bored");
      if (atField) return face("open", "smile", "none", 0.85), mood("reading");
      face("open", "smile", "none", flavour(new Date()) === "late" ? 0.6 : 1);
      if (at && at !== "fav") mood("visiting", placeName(at));
      else mood("watching");
    }
    function placeName(spot: string) {
      if (spot === "home-header") return t("buddy.place.home");
      if (spot.startsWith("today")) return t("buddy.place.today");
      if (spot.startsWith("deal-")) return t("buddy.place.deal");
      if (spot.startsWith("tile-")) return t("buddy.place.card");
      if (spot.startsWith("invoice-")) return t("buddy.place.invoice");
      if (spot === "focus-stage") return t("buddy.place.focus");
      if (spot === "loading") return t("buddy.place.page");
      if (spot === "card") return t("buddy.place.card");
      return t("buddy.place.field");
    }
    function play(eyes: EyeKind, mouth: MouthKind, a: string, ms: number, extra: ExtraKind = "none") {
      face(eyes, mouth, extra);
      anim(a);
      busyUntil = now() + ms;
      later(rest, ms + 20);
    }

    // ---------- going places ----------
    function goHome(force = false) {
      if (!force && atField && atField.isConnected && document.activeElement === atField) return Promise.resolve(false);
      clearTimeout(stayTimer);
      const wasAway = at !== null && at !== "fav";
      at = fav ? "fav" : null;
      atField = null;
      setAway(false);
      const h = homeRect();
      if (!h) return Promise.resolve(false);
      return travel(h.r, h.target).then((ok) => {
        if (ok) rest();
        // Back on the dock: a ripple across its base.
        if (ok && wasAway && !fav) setDock({ landed: getDock().landed + 1 });
        return ok;
      });
    }
    /** A registered spot, or a card marked data-buddy-card="<spot>" (it perches on the card's top edge). */
    function target(spot: string): { el: HTMLElement; r: Rect } | null {
      const s = getSpot(spot);
      if (s) {
        const b = s.getBoundingClientRect();
        if (b.bottom < 0 || b.top > window.innerHeight || b.width === 0) return null;
        return { el: s, r: rectOf(s) };
      }
      const card = document.querySelector<HTMLElement>(`[data-buddy-card="${CSS.escape(spot)}"]`);
      if (!card) return null;
      const b = card.getBoundingClientRect();
      if (b.bottom < 0 || b.top > window.innerHeight) return null;
      return { el: card, r: { x: b.right - 58, y: Math.max(8, b.top - 42), size: 48 } };
    }
    function goTo(spot: string, stay: Stay) {
      const tgt = target(spot);
      if (!tgt || dragging) return Promise.resolve(false);
      clearTimeout(stayTimer);
      at = spot;
      atField = null;
      setAway(true);
      mood("visiting", placeName(spot));
      return travel(tgt.r, tgt.el).then((ok) => {
        if (!ok) return false;
        rest();
        if (typeof stay === "number") stayTimer = later(() => afterThought(() => void goHome()), stay);
        // On the focus stage it says nothing when it lands: there it only reacts to what you do.
        return true;
      });
    }

    // ---------- thoughts ----------
    const dayOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const loadLog = (): ThoughtLog => {
      try {
        const l = JSON.parse(store.get(LOG_KEY) ?? "null") as ThoughtLog | null;
        return rollDay(l && Array.isArray(l.seen) && Array.isArray(l.tipsSeen) ? l : emptyLog(dayOf()), dayOf());
      } catch {
        return emptyLog(dayOf());
      }
    };
    let thoughtSeq = 0;
    let nudges: { key: string; title: string; days: number; href: string }[] = [];
    function show(th: Thought) {
      setMissed(null);
      setThought({ ...th, anchor: { x: pos.x, y: pos.y, size } });
      // It looks up at the thought as it writes it.
      anim("hop");
      face("open", "smile", "none", 1.1);
      look(4, -9);
      busyUntil = now() + 900;
      later(() => (look(0, 0), rest()), 950);
    }
    /** Writes a thought, or keeps it on the dock as a missed one while you're busy. False when it may not think now. */
    function think(kind: ThoughtKind, keys: ThoughtKey[], o: { vars?: Vars; actions?: ThoughtAction[] | ((key: ThoughtKey) => ThoughtAction[]); moment?: boolean; seenId?: string } = {}) {
      if (getThought() || lasting() === "privacy") return false;
      let log = loadLog();
      if (!canThink(log, { kind, moment: o.moment ?? true, now: now(), calm })) return false;
      let key: ThoughtKey | null;
      if (o.seenId) key = log.seen.includes(o.seenId) ? null : keys[0];
      else key = pickLine(keys, log, Math.random, { once: kind === "tip" });
      if (!key) return false;
      log = record(log, kind, o.seenId ?? key, now());
      store.set(LOG_KEY, JSON.stringify(log));
      const actions = typeof o.actions === "function" ? o.actions(key) : (o.actions ?? []);
      const th: Thought = { id: ++thoughtSeq, kind, text: t(key, { name, ...o.vars }), actions, anchor: { x: pos.x, y: pos.y, size } };
      if (document.hidden || atField || dragging) setMissed(th);
      else show(th);
      return true;
    }
    /** Run fn once the current thought is gone (it never leaves mid-sentence). */
    function afterThought(fn: () => void) {
      if (!getThought()) return fn();
      const on = () => {
        window.removeEventListener(THOUGHT_DONE_EVENT, on);
        later(fn, 250);
      };
      window.addEventListener(THOUGHT_DONE_EVENT, on);
    }
    const money = (n?: number) => (n ? n.toLocaleString() : "");
    const winLines = (amount?: number) => (amount ? LINES.win : LINES.win.filter((k) => !t(k).includes("{amount}")));
    const TIP_ACTIONS: Partial<Record<ThoughtKey, ThoughtAction[]>> = {
      "buddy.thoughts.tip.palette": [{ label: t("buddy.thought.tryIt"), event: "alios:palette" }, { label: t("buddy.thought.gotIt") }],
      "buddy.thoughts.tip.focus": [{ label: t("buddy.thought.tryIt"), event: "alios:focus-mode" }, { label: t("buddy.thought.gotIt") }],
    };

    // ---------- reactions ----------
    function variant(m: Moment) {
      return pickVariant(m, CATALOGUE[m], level, Math.random, memory).id;
    }
    function playVariant(id: string) {
      const map: Record<string, () => void> = {
        dance: () => play("happy", "big", "wiggle", 1000),
        spin: () => play("happy", "big", "spin", 900),
        jump: () => play("happy", "big", "jump", 800),
        flip: () => play("stars", "big", "flip", 1000),
        blush: () => play("happy", "big", "squish", 900, "blush"),
        squish: () => play("happy", "big", "squish", 700),
        wink: () => play("wink", "smile", "squish", 700),
        nod: () => (play("open", "smile", "nod", 700), look(0, 0)),
        giggle: () => play("happy", "tiny", "giggle", 700),
        dizzy: () => play("dizzy", "wavy", "wiggle", 1500),
        grumpy: () => play("open", "flat", "giggle", 1200, "grump"),
        hide: () => play("closed", "tiny", "shy", 1200),
        worried: () => (face("open", "wavy", "none", 0.75), look(0, 6)),
        grump: () => face("open", "flat", "grump", 0.75),
        sigh: () => (face("open", "flat", "none", 0.6), look(0, 8)),
        sneeze: () => play("closed", "o", "sneeze", 900),
        upside: () => play("happy", "big", "upside", 1600),
        stars: () => (play("stars", "big", "spin", 1100), spark(16, ["#FFD23F", "#FFFFFF", "#C9C4F5"])),
      };
      (map[id] ?? map.squish)();
    }
    function react(kind: FaceReaction, detail: ReactionDetail) {
      lastActive = now();
      if (lasting() === "privacy") return; // never peeks, even to celebrate
      // A soft concern (focus mode's "Distracted"): a short glance toward the dock, nothing said.
      if (kind === "concerned" && detail.soft) {
        play("open", "o", "nod", 700);
        look(0, 10);
        later(() => look(0, 0), 720);
        return;
      }
      if (kind === "concerned") {
        playVariant(variant("fail"));
        if (Math.random() < 0.6) later(() => think("reaction", LINES.reaction), 600);
        return;
      }
      if (detail.soft) return atField ? undefined : playVariant("nod");
      if (!still() && rareRoll(Math.random)) return playVariant(variant("rare"));
      const size = kind === "won" ? reactionSize(detail) : "small";
      if (size === "small") {
        playVariant(variant("small"));
        if (kind === "won") {
          spark(6);
          if (Math.random() < 0.35) later(() => think("win", winLines(detail.amount), { vars: { amount: money(detail.amount) } }), 700);
        }
        return;
      }
      const best = !!detail.amount && !!known.bestWin && detail.amount > known.bestWin;
      const celebrate = () => {
        later(() => {
          const vars = { amount: money(detail.amount) };
          if (size === "lifetime") think("win", LINES.firstClient);
          else if (best) think("win", LINES.bestWin, { vars });
          else think("win", winLines(detail.amount), { vars });
        }, 900);
        if (size === "lifetime") {
          play("stars", "big", "flip", 1400, "blush");
          spark(24, ["#FFD23F", "#FFFFFF", "#C9C4F5", "#FF8FB1"]);
        } else {
          playVariant(variant("win"));
          spark(18, ["#FFD23F", "#FFFFFF", "#C9C4F5"]);
        }
        mood("celebrating");
      };
      if (detail.spot && !calm && !atField && target(detail.spot))
        void goTo(detail.spot, size === "lifetime" ? 5000 : 4000).then((ok) => ok && lasting() !== "privacy" && celebrate());
      else celebrate();
      if (detail.amount && detail.amount > (known.bestWin ?? 0)) {
        known.bestWin = detail.amount;
        share();
        void rememberBuddy({ bestWin: detail.amount }).catch(() => {});
      }
      if (detail.isFirstClient && !known.firstClientAt) {
        known.firstClientAt = new Date().toISOString();
        share();
        void rememberBuddy({ firstClientAt: known.firstClientAt }).catch(() => {});
      }
    }

    // ---------- events from the app ----------
    const onFace = (e: Event) => {
      const d = (e as CustomEvent<{ kind: FaceReaction } & ReactionDetail>).detail;
      react(d.kind, d);
    };
    const onGo = (e: Event) => {
      const d = (e as CustomEvent<{ spot: string | null; stay?: Stay }>).detail;
      if (!d.spot) void goHome();
      else if (!atField && !calm) void goTo(d.spot, d.stay ?? 4000);
    };
    let greetedOn = settings.memory.lastGreetedOn ?? "";
    const onGreet = (e: Event) => {
      const spot = (e as CustomEvent<{ spot: string }>).detail.spot;
      const d = new Date();
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (greetedOn === today || calm) return;
      const remember = () => {
        greetedOn = today;
        known.lastGreetedOn = today;
        share();
        void rememberBuddy({ lastGreetedOn: today }).catch(() => {});
      };
      // One Oli at a time: the tour's hello is today's hello, so it doesn't greet again on top of it.
      if (document.documentElement.dataset.touring !== undefined) return remember();
      // A dialog is open: not now, the next visit can still say hello.
      if (document.querySelector("dialog[open], [role=dialog][aria-modal=true]")) return;
      const gap = greetedOn ? Math.round((new Date(today).getTime() - new Date(greetedOn).getTime()) / 86_400_000) : 0;
      remember();
      const f = flavour(d);
      void goTo(spot, 3200).then((ok) => {
        if (!ok || lasting() === "privacy") return;
        if (f === "friday") play("happy", "big", "wiggle", 1800);
        else if (f === "monday-morning") {
          play("open", "yawn", "stretch", 1200);
          later(() => face("open", "smile"), 1300);
        }
        else if (f === "late") play("open", "tiny", "nod", 900);
        else play("happy", "big", "squish", 900);
        later(() => {
          if (gap >= 2) think("friend", LINES.missedYou, { vars: { days: gap } });
          else think("mood", f === "friday" ? LINES.friday : f === "monday-morning" ? LINES.monday : f === "late" ? LINES.late : LINES.greet);
        }, 1100);
      });
    };
    // The search palette opens: it glances up toward it (no travel; the palette sits above everything).
    const onPalette = () => {
      if (!calm || atField || lasting() !== "idle") return;
      const dx = window.innerWidth / 2 - (pos.x + size / 2);
      const dy = window.innerHeight * 0.2 - (pos.y + size / 2);
      const m = Math.hypot(dx, dy) || 1;
      look((dx / m) * 12, (dy / m) * 10);
      face("open", "smile", "none", 1.1);
      later(() => (look(0, 0), rest()), 2500);
    };
    const onCalm = (e: Event) => {
      calm = (e as CustomEvent<{ on: boolean }>).detail.on;
      share();
      if (calm) void goHome();
    };

    // spots appearing and disappearing
    let joinT = 0;
    const offRegistry = subscribeBuddy(() => {
      clearTimeout(joinT);
      joinT = window.setTimeout(() => {
        joinActive();
        // Its spot is gone (checked after the debounce, so a spot that re-mounts in the same render, like focus mode
        // changing phase, doesn't send it home and back).
        if (at && at !== "fav" && at !== "field" && at !== "card" && !getSpot(at) && !document.querySelector(`[data-buddy-card="${CSS.escape(at)}"]`)) void goHome();
      }, 400);
      if (pos.x < -100) {
        const h = homeRect();
        if (h) {
          setRect(h.r, h.target);
          rest();
        }
      }
    });
    const offFace = subscribeFace(rest);

    // ---------- gaze, idle, blink ----------
    let raf = 0;
    let lastPointer = { x: 0, y: 0 };
    const wiggle: { t: number; x: number }[] = [];
    const onPointer = (e: PointerEvent) => {
      lastPointer = { x: e.clientX, y: e.clientY };
      wake();
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (dragging) return;
        const cx = pos.x + size / 2;
        const cy = pos.y + size / 2;
        const dx = lastPointer.x - cx;
        const dy = lastPointer.y - cy;
        const m = Math.hypot(dx, dy) || 1;
        if (chaseUntil > now()) {
          const p = clampSpot({ x: pos.x + dx * 0.18, y: pos.y + dy * 0.18 }, size, window.innerWidth, window.innerHeight);
          setRect({ ...p, size }, document.elementFromPoint(p.x, p.y));
          look((dx / m) * 12, (dy / m) * 10);
          return;
        }
        if (atField || now() < busyUntil || calm || lasting() !== "idle") return;
        const k = Math.min(1, m / 400);
        look((dx / m) * 12 * k, (dy / m) * 10 * k);
        // wiggle near it = chase (close friends)
        if (m < 140 && level >= 3 && !still()) {
          wiggle.push({ t: now(), x: lastPointer.x });
          while (wiggle.length && now() - wiggle[0].t > 700) wiggle.shift();
          let flips = 0;
          for (let i = 2; i < wiggle.length; i++) if (Math.sign(wiggle[i].x - wiggle[i - 1].x) !== Math.sign(wiggle[i - 1].x - wiggle[i - 2].x)) flips++;
          if (flips >= 5) {
            wiggle.length = 0;
            chaseUntil = now() + 3500;
            face("happy", "big");
            later(() => {
              chaseUntil = 0;
              if (!atField) void goHome();
            }, 3600);
          }
        }
      });
    };
    function wake() {
      lastActive = now();
      if (idleStage >= 2) {
        idleStage = 0;
        play("open", "o", "startle", 600);
        later(() => play("happy", "big", "squish", 700), 620);
      }
      idleStage = 0;
    }
    const idleTimer = window.setInterval(() => {
      if (fieldGone() || calm || document.hidden || atField || lasting() !== "idle") return;
      const idle = (now() - lastActive) / 60_000;
      if (idle > 2 && idleStage < 1) {
        idleStage = 1;
        look(-12, 0);
        later(() => look(12, -4), 900);
        later(() => look(0, 0), 1800);
      }
      if (idle > 5 && idleStage < 2) {
        idleStage = 2;
        rest();
      }
      if (idle > 10 && idleStage < 3) {
        face("open", "yawn", "none", 0.3);
        anim("stretch");
        later(() => ((idleStage = 3), rest()), 1300);
      }
    }, 15_000);
    let blinkT = 0;
    const blink = () => {
      blinkT = window.setTimeout(() => {
        if (!still() && !document.hidden && svg.dataset.eyes === "open" && now() >= busyUntil && lasting() === "idle") {
          const lid = svg.style.getPropertyValue("--lid") || "1";
          svg.style.setProperty("--lid", "0.08");
          later(() => svg.style.setProperty("--lid", lid), 130);
        }
        blink();
      }, 6000 + Math.random() * 4000);
    };
    blink();

    // ---------- typing companion and privacy ----------
    const fieldOk = (f: EventTarget | null): f is HTMLInputElement | HTMLTextAreaElement =>
      (f instanceof HTMLInputElement && !["checkbox", "radio", "range", "file", "hidden", "submit", "button", "color"].includes(f.type)) || f instanceof HTMLTextAreaElement;
    const sensitive = (f: HTMLInputElement | HTMLTextAreaElement) =>
      isSensitiveField({
        type: f instanceof HTMLInputElement ? f.type : "text",
        id: f.id,
        name: f.name,
        autocomplete: f.autocomplete,
        sensitive: f.hasAttribute("data-sensitive"),
        inSensitiveZone: !!f.closest("[data-sensitive-zone]"),
      });
    let pauseT = 0;
    let resultsT = 0;
    let leaveT = 0;
    function perchOnField(f: HTMLElement) {
      const b = f.getBoundingClientRect();
      return { x: b.right - 48, y: b.top - 34, size: 40 };
    }
    function caretLook(f: HTMLInputElement | HTMLTextAreaElement) {
      const b = f.getBoundingClientRect();
      const fs = parseFloat(getComputedStyle(f).fontSize) * 0.55;
      const x = Math.min(b.width - 20, 12 + (f.value?.length ?? 0) * fs);
      const dx = b.left + x - (pos.x + size / 2);
      const dy = b.top + b.height / 2 - (pos.y + size / 2);
      const m = Math.hypot(dx, dy) || 1;
      look((dx / m) * 13, (dy / m) * 11);
    }
    const releasePrivacy = () => {
      if (!privacyHeld) return;
      buddyPrivacy(false);
      privacyHeld = false;
      privacyField = null;
    };
    /** A focused field removed from the page (some browsers send no focusout): treat it as a blur. */
    const fieldGone = () => {
      if (privacyField && !privacyField.isConnected) releasePrivacy();
      if (atField && !atField.isConnected) {
        atField = null;
        void goHome(true);
        return true;
      }
      return false;
    };
    const onFocusIn = (e: FocusEvent) => {
      const f = e.target;
      fieldGone();
      if (!fieldOk(f)) return;
      // Secrets come first: it covers its eyes even in calm mode or behind a dialog.
      const hide = sensitive(f);
      if (hide && !privacyHeld) {
        buddyPrivacy(true);
        privacyHeld = true;
        privacyField = f;
      } else if (!hide) releasePrivacy();
      if (calm || f.closest("[data-buddy-ignore]") || (f.type === "search" && !f.closest(".palette"))) {
        rest();
        return;
      }
      typingUntil = now() + 60_000;
      clearTimeout(leaveT);
      clearTimeout(stayTimer);
      atField = f;
      at = "field";
      setAway(true);
      void travel(perchOnField(f), f).then((ok) => {
        if (!ok || document.activeElement !== f) return;
        if (hide) {
          face("closed", "tiny", "hands");
          look(10, 0);
          anim("shy");
        } else {
          rest();
          caretLook(f);
        }
      });
    };
    const onInput = (e: Event) => {
      const f = e.target;
      if (!fieldOk(f) || f !== atField) return;
      typingUntil = now() + 60_000;
      if (lasting() === "privacy") return;
      caretLook(f);
      // In search: perk up at results, puzzled when nothing matches.
      if (f.closest(".palette")) {
        clearTimeout(resultsT);
        resultsT = later(() => {
          if (atField !== f || lasting() === "privacy") return;
          const none = !!f.value && f.getAttribute("aria-expanded") === "false";
          if (none) {
            face("open", "wavy", "puzzled", 0.95);
            busyUntil = now() + 1200;
            later(rest, 1250);
          } else if (f.value) {
            look(0, 12);
            face("open", "smile", "none", 1.1);
          }
        }, 350);
      }
      if ((e as InputEvent).data === " " && !still()) {
        look(0, 12);
        later(() => caretLook(f), 160);
      }
      clearTimeout(pauseT);
      pauseT = later(() => atField === f && lasting() !== "privacy" && (look(-6, -10), face("open", "smile", "none", 1.05)), 2000);
    };
    const onFocusOut = (e: FocusEvent) => {
      const f = e.target;
      if (!fieldOk(f)) return;
      if (f === privacyField) releasePrivacy();
      if (f !== atField) {
        rest();
        return;
      }
      typingUntil = now() + 3000;
      clearTimeout(pauseT);
      if (f.getAttribute("aria-invalid") === "true") {
        face("open", "wavy", "puzzled", 0.95);
        look(-8, 6);
        busyUntil = now() + 1300;
      }
      leaveT = later(() => {
        if (fieldOk(document.activeElement) && document.activeElement === atField) return;
        atField = null;
        void goHome(true);
      }, 1400);
    };

    /** A field that already had focus when we arrived (autofocus on a new page): join it. */
    const joinActive = () => {
      const a = document.activeElement;
      if (a && a !== atField && fieldOk(a)) onFocusIn({ target: a } as unknown as FocusEvent);
    };

    // ---------- roaming and peeking (on a budget) ----------
    const busy = () => calm || dragging || document.hidden || now() < typingUntil || !!document.querySelector("dialog[open], [role=dialog]");
    const roamTimer = window.setInterval(() => {
      if (level < 2 || (at && at !== "fav") || now() - lastActive > 10 * 60_000 || now() - lastActive < 6000) return;
      if (!budget.canRoam(now(), busy())) return;
      const cards = [...document.querySelectorAll<HTMLElement>("[data-buddy-card]")].filter((c) => {
        const b = c.getBoundingClientRect();
        return b.top > 60 && b.bottom < window.innerHeight && b.width > 120;
      });
      if (!cards.length) return;
      budget.spend(now());
      const c = cards[Math.floor(Math.random() * cards.length)];
      const b = c.getBoundingClientRect();
      at = "card";
      setAway(true);
      mood("visiting", placeName("card"));
      void travel({ x: b.right - 58, y: b.top - 42, size: 48 }, c).then((ok) => {
        if (!ok) return;
        playVariant(variant("roam") === "giggle" ? "giggle" : "squish");
        look(-8, 8);
        stayTimer = later(goHome, 4500);
      });
    }, 60_000);
    let hoverT = 0;
    const onOver = (e: PointerEvent) => {
      const c = (e.target as Element | null)?.closest?.("[data-buddy-card]");
      clearTimeout(hoverT);
      if (!c || level < 2) return;
      hoverT = window.setTimeout(() => {
        if ((at && at !== "fav") || busy() || now() - lastPeek < 20_000) return;
        lastPeek = now();
        const b = c.getBoundingClientRect();
        at = "card";
        setAway(true);
        void travel({ x: b.right - 24, y: b.bottom - 30, size: 40 }, c).then((ok) => {
          if (!ok) return;
          face("open", "smile", "none", 1.1);
          look(-12, -6);
          stayTimer = later(goHome, 2600);
        });
      }, 2500);
    };

    // ---------- touch: pet, poke, drag, double-click ----------
    let down: { x: number; y: number; ox: number; oy: number; lx: number; ly: number; vx: number; vy: number } | null = null;
    const pokes: number[] = [];
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, ox: pos.x, oy: pos.y, lx: e.clientX, ly: e.clientY, vx: 0, vy: 0 };
      el.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      if (!dragging && Math.hypot(dx, dy) > 6 && window.innerWidth >= 768) {
        dragging = true;
        el.classList.add("is-drag");
        face("open", "o", "none", 1.15);
        clearTimeout(stayTimer);
      }
      if (dragging) {
        const p = clampSpot({ x: down.ox + dx, y: down.oy + dy }, size, window.innerWidth, window.innerHeight);
        setRect({ ...p, size }, document.elementFromPoint(p.x + size / 2, p.y + size / 2));
        // Its eyes look where it's being carried (smoothed), never by how far: a long drag can't push them off its face.
        down.vx = down.vx * 0.6 + (e.clientX - down.lx) * 0.4;
        down.vy = down.vy * 0.6 + (e.clientY - down.ly) * 0.4;
        const m = Math.hypot(down.vx, down.vy);
        const k = Math.min(1, m / 6);
        if (m > 0.5) look((down.vx / m) * GAZE_X * k, (down.vy / m) * GAZE_Y * k);
      }
      if (down) {
        down.lx = e.clientX;
        down.ly = e.clientY;
      }
    };
    const onUp = () => {
      const wasDrag = dragging;
      dragging = false;
      down = null;
      el.classList.remove("is-drag");
      if (wasDrag) {
        fav = { ...pos };
        store.set(FAV_KEY, JSON.stringify(fav));
        at = "fav";
        setAway(false);
        setRect({ ...pos, size: 56 }, document.elementFromPoint(pos.x + 28, pos.y + 28));
        look(0, 0);
        play("happy", "big", "squish", 700);
        return;
      }
      lastActive = now();
      // Sitting on its dock, a click is a click on the dock (its card, or a missed thought).
      if (at === null) {
        const phone = getSpot("home-phone");
        const id = phone && getHome() === phone ? "home-phone" : "home";
        // After this release has finished: opening the card during it would let the browser close it again at once.
        later(() => window.dispatchEvent(new CustomEvent(DOCK_CLICK_EVENT, { detail: { id } })), 0);
      }
      if (lasting() === "privacy") return;
      const tNow = now();
      while (pokes.length && tNow - pokes[0] > 900) pokes.shift();
      pokes.push(tNow);
      if (pokes.length >= 3) {
        pokes.length = 0;
        return playVariant(variant("poke"));
      }
      if (level === 1 && Math.random() < 0.5) return (look(14, 4), play("open", "tiny", "shy", 900));
      playVariant(variant("pet"));
    };
    const onLeave = () => setDock({ hover: false });
    const onEnter = () => {
      if (at === null) setDock({ hover: true });
      if (dragging || calm || now() < busyUntil || lasting() !== "idle" || !el.classList.contains("is-home")) return;
      look(0, -9);
      svg.style.setProperty("--lid", "1.12");
      later(() => {
        if (now() >= busyUntil) svg.style.setProperty("--lid", "1");
      }, 900);
    };
    const onDbl = () => {
      fav = null;
      store.del(FAV_KEY);
      void goHome();
    };
    // A new page: a small hop and a curious glance toward it (from home only).
    const onRoute = () => {
      if (calm || atField || (at && at !== "fav") || now() < busyUntil || lasting() !== "idle") return;
      anim("hop");
      look(12, -4);
      if (Math.random() < 0.3) face("open", "o", "none", 1.1);
      later(() => {
        look(0, 0);
        rest();
      }, 900);
    };
    // Little signs of life while you work: budgeted, never while busy.
    let fidgets = 0;
    let fidgetHour = new Date().getHours();
    const fidgetTimer = window.setInterval(() => {
      const hNow = new Date().getHours();
      if (hNow !== fidgetHour) {
        fidgetHour = hNow;
        fidgets = 0;
      }
      const quiet = now() - lastActive;
      if (fidgets >= 12 || quiet < 15_000 || quiet > 120_000 || busy() || (at && at !== "fav") || lasting() !== "idle" || Math.random() > 0.4) return;
      fidgets++;
      const pickF = Math.floor(Math.random() * 4);
      if (pickF === 0) {
        look(-12, 0);
        later(() => look(12, -4), 800);
        later(() => look(0, 0), 1600);
      } else if (pickF === 1) play("open", "yawn", "stretch", 1200);
      else if (pickF === 2) {
        svg.style.setProperty("--lid", "0.08");
        later(() => svg.style.setProperty("--lid", "1"), 120);
        later(() => svg.style.setProperty("--lid", "0.08"), 260);
        later(() => svg.style.setProperty("--lid", "1"), 380);
      } else play("happy", "tiny", "giggle", 700);
    }, 40_000);
    const onPet = () => {
      lastActive = now();
      if (lasting() !== "privacy") playVariant(variant("pet"));
    };

    // ---------- daily life: a few thoughts a day, nudges from your data, tips ----------
    const loadNudges = () => {
      if (document.hidden) return;
      buddyNudges()
        .then((n) => (nudges = n))
        .catch(() => {});
    };
    later(loadNudges, 8000);
    const nudgeTimer = window.setInterval(loadNudges, 20 * 60_000);
    const metDays = daysTogether(new Date(settings.metAt), new Date());
    const lifeTimer = window.setInterval(() => {
      const quiet = now() - lastActive;
      if (getThought() || getMissed() || busy() || (at && at !== "fav") || lasting() !== "idle" || now() < busyUntil || quiet < 8000 || quiet > 5 * 60_000) return;
      if (Math.random() > 0.3) return;
      const seen = loadLog().seen;
      const n = nudges.find((x) => !seen.includes(`n:${x.key}`));
      const options: (() => boolean)[] = [() => think("mood", flavour(new Date()) === "late" ? LINES.late : LINES.small, { moment: false })];
      if (n)
        options.push(() =>
          think("nudge", n.days < 0 ? LINES.nudgeLate : LINES.nudgeToday, {
            moment: false,
            seenId: `n:${n.key}`,
            vars: { title: n.title, days: -n.days },
            actions: [{ label: t("buddy.thought.open"), href: n.href, primary: true }, { label: t("buddy.thought.later") }],
          }),
        );
      if (metDays <= 14) options.push(() => think("tip", LINES.tip, { moment: false, actions: (k) => TIP_ACTIONS[k] ?? [{ label: t("buddy.thought.gotIt") }] }));
      for (const f of options.sort(() => Math.random() - 0.5)) if (f()) break;
    }, 60_000);
    // You gave it a name: it tries it on.
    const onRenamed = (e: Event) => {
      name = (e as CustomEvent<{ name: string }>).detail.name;
      share();
      if (lasting() === "privacy") return;
      play("happy", "big", "squish", 900, "blush");
      // If you named it from its card, it says so once the card is closed (not under it).
      const card = document.querySelector<HTMLElement>(".buddy-card:popover-open");
      if (card) card.addEventListener("toggle", () => later(() => think("friend", LINES.renamed), 400), { once: true });
      else later(() => think("friend", LINES.renamed), 700);
    };
    const onReplay = () => {
      const m = getMissed();
      if (m && lasting() !== "privacy") show(m);
    };
    // A new friendship level since last time: the ring fills, a backflip, a thought.
    const prevLevel = Number(store.get(LEVEL_KEY) ?? "0");
    store.set(LEVEL_KEY, String(level));
    if (prevLevel && level > prevLevel)
      later(() => {
        setDock({ levelUp: true });
        later(() => setDock({ levelUp: false }), 1800);
        play("stars", "big", "flip", 1000);
        think("friend", LINES.levelUp, { vars: { level: t(`buddy.settings.levels.${LEVELS.find((l) => l.level === level)!.key}`) } });
      }, 2500);

    // ---------- keep it in place ----------
    let placeRaf = 0;
    const replace = () => {
      if (placeRaf) return;
      placeRaf = requestAnimationFrame(() => {
        placeRaf = 0;
        if (dragging || chaseUntil > now() || el.getAnimations().length) return;
        if (fieldGone()) return;
        if (atField) return setRect(perchOnField(atField), atField);
        if (at && at !== "fav" && at !== "card") {
          const tgt = target(at);
          if (tgt) return setRect(tgt.r, tgt.el);
          return void goHome();
        }
        if (at === "card") return void goHome();
        const h = homeRect();
        if (h) setRect(h.r, h.target);
      });
    };
    const onOnline = () => ((offline = !navigator.onLine), rest());
    const onVisible = () => {
      if (!document.hidden && faceSnapshot().focus > 0) {
        look(0, -8);
        face("open", "smile");
        later(rest, 1200);
      }
    };

    window.addEventListener(FACE_EVENT, onFace);
    window.addEventListener(BUDDY_GO_EVENT, onGo);
    window.addEventListener(BUDDY_GREET_EVENT, onGreet);
    window.addEventListener(BUDDY_CALM_EVENT, onCalm);
    window.addEventListener("alios:palette", onPalette);
    window.addEventListener("alios:buddy-forget", onDbl);
    window.addEventListener("alios:buddy-pet", onPet);
    window.addEventListener("alios:buddy-route", onRoute);
    window.addEventListener(REPLAY_EVENT, onReplay);
    window.addEventListener(BUDDY_RENAMED_EVENT, onRenamed);
    // The sidebar collapsing or expanding moves the bed without a resize event.
    const onTransition = (e: TransitionEvent) => {
      if ((e.target as Element | null)?.closest?.("aside")) replace();
    };
    document.addEventListener("transitionend", onTransition);
    const layout = new MutationObserver(replace);
    layout.observe(document.documentElement, { attributes: true, attributeFilter: ["data-sidebar", "data-theme"] });
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("resize", replace);
    window.addEventListener("scroll", replace, { passive: true, capture: true });
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("input", onInput);
    document.addEventListener("pointerover", onOver);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("dblclick", onDbl);
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);

    // The top layer: shown above everything; raised again whenever a dialog opens on top of it.
    const raise = () => {
      try {
        if (el.matches(":popover-open")) el.hidePopover();
        el.showPopover();
      } catch {}
      // A thought it's writing stays above it.
      document.querySelectorAll<HTMLElement>(".buddy-thought").forEach((th) => {
        try {
          th.hidePopover();
          th.showPopover();
        } catch {}
      });
    };
    raise();
    const dialogs = new MutationObserver((records) => {
      if (records.some((r) => r.target instanceof HTMLDialogElement && (r.target as HTMLDialogElement).open)) raise();
    });
    dialogs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });

    // start at home
    const h = homeRect();
    if (h) setRect(h.r, h.target);
    if (fav) at = "fav";
    rest();
    later(() => joinActive(), 600);

    return () => {
      clearTimeout(joinT);
      offRegistry();
      offFace();
      timers.forEach(clearTimeout);
      clearTimeout(stayTimer);
      clearTimeout(blinkT);
      clearTimeout(hoverT);
      clearInterval(idleTimer);
      clearInterval(roamTimer);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(placeRaf);
      if (privacyHeld) buddyPrivacy(false);
      window.removeEventListener(FACE_EVENT, onFace);
      window.removeEventListener(BUDDY_GO_EVENT, onGo);
      window.removeEventListener(BUDDY_GREET_EVENT, onGreet);
      window.removeEventListener(BUDDY_CALM_EVENT, onCalm);
      window.removeEventListener("alios:palette", onPalette);
      window.removeEventListener("alios:buddy-forget", onDbl);
      window.removeEventListener("alios:buddy-pet", onPet);
      window.removeEventListener("alios:buddy-route", onRoute);
      window.removeEventListener(REPLAY_EVENT, onReplay);
      window.removeEventListener(BUDDY_RENAMED_EVENT, onRenamed);
      clearInterval(lifeTimer);
      clearInterval(nudgeTimer);
      el.removeEventListener("pointerleave", onLeave);
      clearInterval(fidgetTimer);
      document.removeEventListener("transitionend", onTransition);
      layout.disconnect();
      dialogs.disconnect();
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("resize", replace);
      window.removeEventListener("scroll", replace, { capture: true });
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("input", onInput);
      document.removeEventListener("pointerover", onOver);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("dblclick", onDbl);
      el.removeEventListener("pointerenter", onEnter);
    };
    // The engine reads settings once at mount; calm changes arrive as events.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    // popover="manual" puts the buddy in the browser's top layer, so it can live inside dialogs (search, focus mode).
    <>
      <div ref={root} popover="manual" className="buddy" data-tone="brand" aria-hidden="true">
        <div ref={bodyRef} className="buddy-body">
          <BuddyFace />
        </div>
      </div>
      <BuddyThought />
    </>
  );
}
