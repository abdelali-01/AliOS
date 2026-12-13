"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Minus, Pause, Play, Plus, ScrollText, X } from "lucide-react";
import { saveScript } from "@/app/actions/content";
import { formatSeconds, spokenSeconds } from "@/lib/content";
import { useUnsavedChanges } from "@/lib/hooks/use-unsaved-changes";
import { ActionForm, SubmitButton } from "../action-form";

type Script = { hook: string; body: string; cta: string };
type Editable = Exclude<keyof Script, "cta">;

const SECTIONS: { key: Editable; name: string; label: string; hint: string; rows: number }[] = [
  { key: "hook", name: "scriptHook", label: "Hook", hint: "The first 3 seconds. Stop the scroll.", rows: 2 },
  { key: "body", name: "scriptBody", label: "Body", hint: "One idea, short sentences, mix in the FR/EN tech words you actually say.", rows: 9 },
];

/** Hook and body are typed here; the call to action is the CTAs' spoken lines, edited in the CTAs tab. */
export function ScriptEditor({ id, initial, ctaHref }: { id: string; initial: Script; ctaHref: string }) {
  const [script, setScript] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [reading, setReading] = useState(false);
  const dirty = script.hook !== saved.hook || script.body !== saved.body;
  useUnsavedChanges(dirty);
  const total = spokenSeconds(script.hook, script.body, script.cta);

  return (
    <ActionForm action={saveScript} successText="Script saved" onSuccess={() => setSaved(script)} className="space-y-5">
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13.5px] text-muted">
          About <span className="num font-semibold text-ink">{formatSeconds(total)}</span> spoken
          {total > 90 && <span className="text-due">, long for a Reel</span>}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => setReading(true)} disabled={!total} className="btn">
            <ScrollText size={15} aria-hidden /> Read mode
          </button>
          <SubmitButton pendingText="Saving…" className={dirty ? "btn btn-primary" : "btn text-muted"}>{dirty ? "Save script" : "Saved"}</SubmitButton>
        </div>
      </div>

      {SECTIONS.map((s, i) => (
        <div key={s.key} className="relative">
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <label htmlFor={`script-${s.key}`} className="flex items-baseline gap-2 font-display text-[15px] font-semibold">
              <span className="num flex size-5 items-center justify-center rounded-full bg-primary text-[11px] text-on-primary" aria-hidden>{i + 1}</span>
              {s.label}
            </label>
            <span className="num text-[12.5px] text-faint">{formatSeconds(spokenSeconds(script[s.key]))}</span>
          </div>
          <textarea
            id={`script-${s.key}`}
            name={s.name}
            dir="auto"
            rows={s.rows}
            value={script[s.key]}
            onChange={(e) => setScript((cur) => ({ ...cur, [s.key]: e.target.value }))}
            placeholder={s.hint}
            className={`input text-[15px] leading-relaxed ${s.key === "hook" ? "font-semibold" : ""}`}
          />
        </div>
      ))}

      <div>
        <div className="mb-1.5 flex items-baseline justify-between gap-3">
          <span className="flex items-baseline gap-2 font-display text-[15px] font-semibold">
            <span className="num flex size-5 items-center justify-center rounded-full bg-primary text-[11px] text-on-primary" aria-hidden>3</span>
            Call to action
          </span>
          <span className="flex items-baseline gap-3">
            <span className="num text-[12.5px] text-faint">{formatSeconds(spokenSeconds(script.cta))}</span>
            <Link href={ctaHref} scroll={false} className="link text-[13px]">{script.cta ? "Edit CTAs" : "Add a CTA"}</Link>
          </span>
        </div>
        {script.cta ? (
          <p dir="auto" className="rounded-lg border border-dashed border-line px-3 py-2.5 text-[15px] leading-relaxed whitespace-pre-line text-muted">{script.cta}</p>
        ) : (
          <p className="rounded-lg border border-dashed border-line px-3 py-2.5 text-[13.5px] text-faint">What you ask for comes from the CTAs: comment a keyword, follow, save…</p>
        )}
      </div>

      {reading && <ReadMode script={script} onClose={() => setReading(false)} />}
    </ActionForm>
  );
}

/** Full-screen teleprompter: big text, optional auto-scroll. */
function ReadMode({ script, onClose }: { script: Script; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(34);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(40); // pixels per second

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      scroller.current?.scrollBy(0, ((now - last) / 1000) * speed);
      last = now;
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, speed]);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-label="Read mode"
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-[#0f0e1a] p-0 text-[#f5f3fd] backdrop:bg-black"
    >
      <div className="flex h-full flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-3">
          <button type="button" onClick={() => setPlaying((p) => !p)} className="btn btn-primary btn-sm" aria-pressed={playing}>
            {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />} {playing ? "Pause" : "Scroll"}
          </button>
          <label className="flex items-center gap-2 text-[13px] text-white/70">
            Speed
            <input type="range" min={10} max={120} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="accent-(--primary)" />
          </label>
          <span className="flex-1" />
          <button type="button" onClick={() => setSize((s) => Math.max(20, s - 4))} className="icon-btn text-white/80 hover:bg-white/10 hover:text-white" aria-label="Smaller text"><Minus size={16} /></button>
          <button type="button" onClick={() => setSize((s) => Math.min(72, s + 4))} className="icon-btn text-white/80 hover:bg-white/10 hover:text-white" aria-label="Bigger text"><Plus size={16} /></button>
          <button type="button" onClick={() => dialog.current?.close()} className="icon-btn text-white/80 hover:bg-white/10 hover:text-white" aria-label="Close read mode"><X size={18} /></button>
        </div>
        <div ref={scroller} className="flex-1 overflow-y-auto px-6 py-[30vh]">
          <div dir="auto" className="mx-auto max-w-3xl space-y-[1.2em] leading-[1.35] whitespace-pre-line" style={{ fontSize: size }}>
            {script.hook && <p className="font-bold text-[#c9c4f5]">{script.hook}</p>}
            {script.body && <p>{script.body}</p>}
            {script.cta && <p className="font-semibold text-[#fde68a]">{script.cta}</p>}
          </div>
        </div>
      </div>
    </dialog>
  );
}
