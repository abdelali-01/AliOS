"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Eraser, PenLine, Trash2, Undo2, Upload } from "lucide-react";
import { removeSignature, saveSignature } from "@/app/actions/settings";
import { SIGNATURE_MAX_LENGTH } from "@/lib/blocks";
import { useToast } from "./ui/toaster";

type Point = { x: number; y: number };
type Stroke = Point[];

const INK = "#14183a";
/** Drawn at 2× for a crisp print, in a 3:1 box. */
const W = 1200;
const H = 400;
/** The widest signature kept, in pixels, after trimming. */
const MAX_OUT = 900;

/**
 * Your signature for documents: drawn on a pad or uploaded as an image (a scan
 * of your signature and stamp works). Saved as a trimmed PNG with a
 * transparent background, so it sits cleanly in the PDF's signing box.
 */
export function SignaturePad({ initial }: { initial: string | null }) {
  const [saved, setSaved] = useState(initial);
  const [editing, setEditing] = useState(!initial);
  const [mode, setMode] = useState<"draw" | "upload">("draw");
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [upload, setUpload] = useState<HTMLCanvasElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<Stroke | null>(null);
  const toast = useToast();

  const redraw = useCallback((list: Stroke[]) => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of list) drawStroke(ctx, s);
  }, []);

  useEffect(() => {
    if (editing && mode === "draw") redraw(strokes);
  }, [editing, mode, strokes, redraw]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = [point(e)];
    setError(null);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    drawing.current.push(point(e));
    redraw([...strokes, drawing.current]);
  };
  const up = () => {
    if (!drawing.current) return;
    const s = drawing.current;
    drawing.current = null;
    setStrokes((list) => [...list, s]);
  };

  const pickFile = (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      setError("Use a PNG, JPG or WebP image.");
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      setUpload(imageToInk(img));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError("That image couldn't be opened.");
    };
    img.src = url;
  };

  const save = () => {
    const source = mode === "draw" ? canvas.current : upload;
    const png = source ? exportTrimmed(source) : null;
    if (!png) {
      setError(mode === "draw" ? "Draw your signature first." : "Choose an image first.");
      return;
    }
    start(async () => {
      const res = await saveSignature(png);
      if (res?.error) {
        setError(res.error);
        return;
      }
      setSaved(png);
      setEditing(false);
      setStrokes([]);
      setUpload(null);
      toast({ title: "Signature saved" });
    });
  };

  const remove = () => {
    start(async () => {
      await removeSignature();
      setSaved(null);
      setEditing(true);
      toast({ title: "Signature removed" });
    });
  };

  if (!editing && saved) {
    return (
      <div className="space-y-3">
        <div className="flex h-28 items-center justify-center rounded-lg bg-white p-3 ring-1 ring-line">
          {/* eslint-disable-next-line @next/next/no-img-element -- an inline data URL */}
          <img src={saved} alt="Your saved signature" className="max-h-full max-w-full object-contain" />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing(true)} className="btn btn-ghost btn-sm">
            <PenLine size={14} aria-hidden /> Replace
          </button>
          <button type="button" onClick={remove} disabled={pending} className="btn btn-ghost btn-sm hover:!text-late">
            <Trash2 size={14} aria-hidden /> {pending ? "Removing…" : "Remove"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="How to add your signature" className="tabs w-fit">
        <button type="button" role="tab" aria-selected={mode === "draw"} onClick={() => setMode("draw")} className="tab">
          <PenLine size={14} aria-hidden /> Draw
        </button>
        <button type="button" role="tab" aria-selected={mode === "upload"} onClick={() => setMode("upload")} className="tab">
          <Upload size={14} aria-hidden /> Upload
        </button>
      </div>

      {mode === "draw" ? (
        <div className="space-y-2">
          {/* Always white, like the paper it lands on, in every theme. */}
          <div className="relative overflow-hidden rounded-lg bg-white ring-1 ring-line">
            <canvas
              ref={canvas}
              width={W}
              height={H}
              role="img"
              aria-label="Signature pad. Draw with your mouse, finger or pen, or use Upload instead."
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              className="block aspect-[3/1] w-full cursor-crosshair touch-none"
            />
            <div aria-hidden className="pointer-events-none absolute inset-x-6 bottom-[28%] border-b border-dashed border-[#c9cbd8]" />
            {strokes.length === 0 && (
              <p aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center text-[13px] text-[#8a8da3]">Sign here</p>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setStrokes((s) => s.slice(0, -1))} disabled={!strokes.length} className="btn btn-ghost btn-sm">
              <Undo2 size={14} aria-hidden /> Undo
            </button>
            <button type="button" onClick={() => setStrokes([])} disabled={!strokes.length} className="btn btn-ghost btn-sm">
              <Eraser size={14} aria-hidden /> Clear
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <label htmlFor="signature-file" className="label">Signature image</label>
          <input
            id="signature-file"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => pickFile(e.target.files?.[0])}
            className="input file:mr-3 file:rounded-md file:border-0 file:bg-tint file:px-3 file:py-1 file:text-[13px] file:font-medium"
          />
          <p className="hint">A scan or photo of your signature, with your stamp if you use one. A white background is made transparent.</p>
          {upload && (
            <div className="flex h-28 items-center justify-center rounded-lg bg-white p-3 ring-1 ring-line">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local preview */}
              <img src={upload.toDataURL("image/png")} alt="Preview of the uploaded signature" className="max-h-full max-w-full object-contain" />
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-[13px] text-late">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={pending} className="btn btn-primary btn-sm">
          {pending ? "Saving…" : "Save signature"}
        </button>
        {saved && (
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setError(null);
            }}
            className="btn btn-ghost btn-sm"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

/** A smooth line through the points: quadratic curves between midpoints. */
function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
  if (!s.length) return;
  ctx.beginPath();
  ctx.moveTo(s[0].x, s[0].y);
  if (s.length === 1) {
    ctx.lineTo(s[0].x + 0.1, s[0].y + 0.1);
  } else {
    for (let i = 1; i < s.length - 1; i++) {
      const mx = (s[i].x + s[i + 1].x) / 2;
      const my = (s[i].y + s[i + 1].y) / 2;
      ctx.quadraticCurveTo(s[i].x, s[i].y, mx, my);
    }
    const last = s[s.length - 1];
    ctx.lineTo(last.x, last.y);
  }
  ctx.stroke();
}

/** Draws an uploaded image at most MAX_OUT wide, with near-white turned transparent. */
function imageToInk(img: HTMLImageElement) {
  const scale = Math.min(1, MAX_OUT / img.naturalWidth);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * scale));
  c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const light = (px[i] + px[i + 1] + px[i + 2]) / 3;
    // Paper becomes transparent; the edge fades so lines stay smooth.
    if (light > 235) px[i + 3] = 0;
    else if (light > 200) px[i + 3] = Math.round(px[i + 3] * ((235 - light) / 35));
  }
  ctx.putImageData(data, 0, 0);
  return c;
}

/** The inked area plus a small margin, as a PNG data URL, or null when blank. */
function exportTrimmed(source: HTMLCanvasElement): string | null {
  const ctx = source.getContext("2d");
  if (!ctx) return null;
  const { width, height } = source;
  const px = ctx.getImageData(0, 0, width, height).data;
  let top = height, left = width, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (px[(y * width + x) * 4 + 3] > 8) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < 0) return null;
  const pad = 8;
  left = Math.max(0, left - pad);
  top = Math.max(0, top - pad);
  right = Math.min(width - 1, right + pad);
  bottom = Math.min(height - 1, bottom + pad);
  const w = right - left + 1;
  const h = bottom - top + 1;

  // Shrink until it fits the stored size limit.
  for (let scale = Math.min(1, MAX_OUT / w); scale > 0.1; scale *= 0.75) {
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(w * scale));
    out.height = Math.max(1, Math.round(h * scale));
    out.getContext("2d")!.drawImage(source, left, top, w, h, 0, 0, out.width, out.height);
    const url = out.toDataURL("image/png");
    if (url.length <= SIGNATURE_MAX_LENGTH) return url;
  }
  return null;
}
