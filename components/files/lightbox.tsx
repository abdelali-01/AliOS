"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, ExternalLink, Loader2, Minus, Plus, X } from "lucide-react";
import { FILE_LABEL, formatBytes } from "@/lib/files";
import type { FileItem } from "./file-list";

const MIN = 1;
const MAX = 6;
/** How far a swipe must travel to change picture. */
const SWIPE_PX = 60;

const BTN =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-full text-white/85 transition-colors duration-150 hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:pointer-events-none disabled:opacity-35";
/** The previous/next arrows: big glass discs centred on each side. */
const SIDE =
  "absolute top-1/2 z-10 inline-flex size-14 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white shadow-[0_8px_24px_rgb(0_0_0/0.4)] backdrop-blur-md transition-[background-color,transform] duration-150 hover:scale-105 hover:bg-black/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-95 motion-reduce:transition-none max-sm:size-12";

const src = (id: string, q = "") => `/api/files/${id}${q}`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type View = { scale: number; x: number; y: number };
const FIT: View = { scale: 1, x: 0, y: 0 };

/**
 * Full-screen image viewer: zoom with the wheel, a double-click, a pinch or the
 * +/− buttons; drag to look around once zoomed; arrows, keys, swipes or the
 * strip below to move between pictures.
 */
export function Lightbox({ images, at, onMove, onClose }: { images: FileItem[]; at: number; onMove: (i: number) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLOListElement>(null);
  const [view, setView] = useState<View>(FIT);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ startX: number; startY: number; view: View; dist: number; mid: { x: number; y: number } } | null>(null);

  const f = images[at];
  const many = images.length > 1;
  const go = (step: number) => onMove((at + step + images.length) % images.length);

  // A new picture starts fitted to the screen.
  const [shown, setShown] = useState(f.id);
  if (shown !== f.id) {
    setShown(f.id);
    setView(FIT);
  }

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) {
      d.showModal();
      // Focus the viewer, not its first button, so the keys work without a stray focus ring.
      d.focus();
    }
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = before;
    };
  }, []);

  // The neighbours load in the background, so moving along is instant.
  useEffect(() => {
    if (!many) return;
    for (const step of [1, -1]) new Image().src = src(images[(at + step + images.length) % images.length].id);
  }, [at, images, many]);

  useEffect(() => {
    strip.current?.querySelector<HTMLElement>("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [at]);

  /** Zooms to `scale`, keeping the point under (px, py) — relative to the stage's centre — where it is. */
  const zoomTo = (scale: number, px = 0, py = 0, from = view): View => {
    const s = clamp(scale, MIN, MAX);
    if (s === MIN) return FIT;
    const k = s / from.scale;
    return limit({ scale: s, x: px - (px - from.x) * k, y: py - (py - from.y) * k });
  };

  /** Keeps a zoomed picture from being dragged off the screen. */
  const limit = (v: View): View => {
    const r = stage.current?.getBoundingClientRect();
    if (!r) return v;
    const mx = (r.width * (v.scale - 1)) / 2;
    const my = (r.height * (v.scale - 1)) / 2;
    return { scale: v.scale, x: clamp(v.x, -mx, mx), y: clamp(v.y, -my, my) };
  };

  const fromCentre = (clientX: number, clientY: number) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: clientX - r.left - r.width / 2, y: clientY - r.top - r.height / 2 };
  };

  const zoomBy = (factor: number) => setView((v) => zoomTo(v.scale * factor, 0, 0, v));
  const zoomed = view.scale > 1.01;

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      aria-label={`${f.name}, picture ${at + 1} of ${images.length}`}
      onClose={onClose}
      onCancel={(e) => {
        // Escape zooms back out first, then closes.
        if (zoomed) {
          e.preventDefault();
          setView(FIT);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" && many) go(1);
        else if (e.key === "ArrowLeft" && many) go(-1);
        else if (e.key === "+" || e.key === "=") zoomBy(1.5);
        else if (e.key === "-") zoomBy(1 / 1.5);
        else if (e.key === "0") setView(FIT);
        else return;
        e.preventDefault();
      }}
      className="fixed inset-0 m-0 flex h-dvh max-h-none w-screen max-w-none flex-col bg-[rgb(8_7_16/0.97)] p-0 text-white outline-none backdrop:bg-black/80"
    >
      {/* Top bar: what it is, zoom, and the way out. */}
      <header className="relative z-10 flex items-center gap-3 bg-gradient-to-b from-black/70 to-transparent px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-4 sm:px-6">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold" dir="auto">{f.name}</p>
          <p className="num text-[13px] text-white/60">
            {FILE_LABEL[f.label as keyof typeof FILE_LABEL] ?? f.label} · {formatBytes(f.bytes)}
          </p>
        </div>
        {/* Zoom, then the file's own actions, each group on its own glass pill. */}
        <div className="hidden items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.08] p-1 backdrop-blur-md sm:flex">
          <Tool label="Zoom out (−)" onClick={() => zoomBy(1 / 1.5)} disabled={!zoomed}>
            <Minus size={20} aria-hidden />
          </Tool>
          <button
            type="button"
            onClick={() => setView(FIT)}
            className="num h-11 min-w-16 rounded-full px-2 text-[14px] font-semibold text-white/90 transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
            title="Fit to screen (0)"
          >
            {Math.round(view.scale * 100)}%
          </button>
          <Tool label="Zoom in (+)" onClick={() => zoomBy(1.5)} disabled={view.scale >= MAX}>
            <Plus size={20} aria-hidden />
          </Tool>
        </div>
        <div className="flex items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.08] p-1 backdrop-blur-md">
          <a href={src(f.id)} target="_blank" rel="noreferrer" aria-label="Open the original" title="Open the original" className={`${BTN} max-sm:hidden`}>
            <ExternalLink size={20} aria-hidden />
          </a>
          <a href={src(f.id, "?dl=1")} aria-label="Download" title="Download" className={BTN}>
            <Download size={20} aria-hidden />
          </a>
          <span aria-hidden className="mx-0.5 h-6 w-px bg-white/15" />
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close (Esc)" title="Close (Esc)" className={BTN}>
            <X size={22} aria-hidden />
          </button>
        </div>
      </header>

      {/* The picture. */}
      <div
        ref={stage}
        className={`relative min-h-0 flex-1 touch-none overflow-hidden select-none ${zoomed ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in"}`}
        onWheel={(e) => {
          const p = fromCentre(e.clientX, e.clientY);
          setView((v) => zoomTo(v.scale * Math.exp(-e.deltaY * 0.0025), p.x, p.y, v));
        }}
        onDoubleClick={(e) => {
          if ((e.target as Element).closest("button")) return;
          const p = fromCentre(e.clientX, e.clientY);
          setView((v) => (v.scale > 1.01 ? FIT : zoomTo(2.5, p.x, p.y, v)));
        }}
        onPointerDown={(e) => {
          // The arrows are buttons; they keep their own clicks.
          if ((e.target as Element).closest("button")) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const pts = [...pointers.current.values()];
          const mid = pts.length === 2 ? fromCentre((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2) : { x: 0, y: 0 };
          const dist = pts.length === 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
          gesture.current = { startX: e.clientX, startY: e.clientY, view, dist, mid };
          setDragging(true);
        }}
        onPointerMove={(e) => {
          if (!pointers.current.has(e.pointerId) || !gesture.current) return;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const g = gesture.current;
          const pts = [...pointers.current.values()];
          if (pts.length === 2 && g.dist) {
            // Pinch: scale by how far the fingers spread, around where they started.
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            setView(zoomTo(g.view.scale * (dist / g.dist), g.mid.x, g.mid.y, g.view));
          } else if (g.view.scale > 1.01) {
            setView(limit({ ...g.view, x: g.view.x + e.clientX - g.startX, y: g.view.y + e.clientY - g.startY }));
          } else {
            // Not zoomed: the picture follows the finger sideways, as a swipe.
            setView({ scale: 1, x: e.clientX - g.startX, y: 0 });
          }
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          const g = gesture.current;
          if (pointers.current.size > 0) {
            // One finger lifted from a pinch: carry on panning from here.
            const [p] = [...pointers.current.values()];
            gesture.current = { startX: p.x, startY: p.y, view, dist: 0, mid: { x: 0, y: 0 } };
            return;
          }
          setDragging(false);
          gesture.current = null;
          if (g && g.view.scale <= 1.01 && view.scale <= 1.01) {
            const dx = e.clientX - g.startX;
            if (many && Math.abs(dx) > SWIPE_PX) go(dx < 0 ? 1 : -1);
            setView(FIT);
          }
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          gesture.current = null;
          setDragging(false);
        }}
      >
        {loaded !== f.id && (
          <span className="absolute inset-0 flex items-center justify-center text-white/60" aria-hidden>
            <Loader2 size={28} className="animate-spin motion-reduce:animate-none" />
          </span>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element -- a signed redirect, not a static asset */}
        <img
          key={f.id}
          src={src(f.id)}
          alt={f.name}
          draggable={false}
          onLoad={() => setLoaded(f.id)}
          style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})` }}
          className={`absolute inset-0 m-auto max-h-full max-w-full object-contain p-2 will-change-transform sm:p-6 ${
            dragging ? "" : "transition-transform duration-200 ease-out motion-reduce:transition-none"
          } ${loaded === f.id ? "opacity-100" : "opacity-0"}`}
        />

        {many && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Previous picture (←)" title="Previous (←)" className={`${SIDE} left-3 sm:left-6`}>
              <ChevronLeft size={28} aria-hidden />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Next picture (→)" title="Next (→)" className={`${SIDE} right-3 sm:right-6`}>
              <ChevronRight size={28} aria-hidden />
            </button>
            <span className="num pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-white/10 bg-black/55 px-3 py-1 text-[13px] font-medium text-white/90 backdrop-blur-md">
              {at + 1} / {images.length}
            </span>
          </>
        )}
      </div>

      {/* Every picture, to jump straight to one. */}
      {many && (
        <ol ref={strip} aria-label="Pictures" className="flex shrink-0 justify-center-safe gap-2 overflow-x-auto bg-gradient-to-t from-black/60 to-transparent px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] [scrollbar-width:none]">
          {images.map((img, i) => (
            <li key={img.id} className="shrink-0">
              <button
                type="button"
                onClick={() => onMove(i)}
                aria-current={i === at ? "true" : undefined}
                aria-label={`Picture ${i + 1}: ${img.name}`}
                className={`block overflow-hidden rounded-lg transition-[opacity,box-shadow] ${
                  i === at ? "opacity-100 ring-2 ring-white ring-offset-2 ring-offset-black" : "opacity-50 hover:opacity-90"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- a signed redirect, not a static asset */}
                <img src={src(img.id, "?v=thumb")} alt="" loading="lazy" className="h-16 w-24 object-cover" />
              </button>
            </li>
          ))}
        </ol>
      )}
      <p className="sr-only" aria-live="polite">
        {zoomed ? `Zoomed to ${Math.round(view.scale * 100)}%` : ""}
      </p>
    </dialog>
  );
}

function Tool({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className={BTN}>
      {children}
    </button>
  );
}
