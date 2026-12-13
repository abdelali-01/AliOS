"use client";

import { useRef, useState, useTransition } from "react";
import { Check, ImageOff, ListPlus, Plus, X } from "lucide-react";
import { saveShotList, savePublish, setContentStatus, setCover } from "@/app/actions/content";
import { CAPTION_LIMIT, PLATFORMS } from "@/lib/content";
import type { ContentPiece, ShotItem } from "@/lib/db/schema";
import { useUnsavedChanges } from "@/lib/hooks/use-unsaved-changes";
import { ActionForm, SubmitButton } from "../action-form";
import { CopyButton } from "../ui/copy-button";
import { useToast } from "../ui/toaster";

type Piece = Pick<
  ContentPiece,
  | "id"
  | "status"
  | "platforms"
  | "links"
  | "scheduledFor"
  | "scheduledTime"
  | "publishedOn"
  | "captionMode"
  | "caption"
  | "captions"
  | "audio"
  | "onScreenText"
  | "collab"
  | "notes"
>;

function Counter({ length, limit }: { length: number; limit?: number }) {
  if (!limit) return <span className="num text-[12px] text-faint">{length}</span>;
  const over = length > limit;
  return (
    <span className={`num text-[12px] ${over ? "font-semibold text-late" : length > limit * 0.9 ? "text-due" : "text-faint"}`}>
      {length.toLocaleString("en")} / {limit.toLocaleString("en")}
    </span>
  );
}

/** Where it goes, when, and what the caption says. One caption everywhere, or one per platform. */
export function PublishPanel({ piece, ctaLines }: { piece: Piece; ctaLines: string[] }) {
  const [platforms, setPlatforms] = useState<string[]>(piece.platforms);
  const [mode, setMode] = useState(piece.captionMode === "per_platform" ? "per_platform" : "shared");
  const [caption, setCaption] = useState(piece.caption ?? "");
  const [captions, setCaptions] = useState<Record<string, string>>(piece.captions ?? {});
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);
  const fields = useRef<HTMLDivElement>(null);
  const toast = useToast();
  // A post link or a published date means it's out; Stats only counts it once it's marked published.
  const offerPublished = () => {
    if (piece.status === "published") return;
    const filled = [...(fields.current?.querySelectorAll<HTMLInputElement>('input[name^="link:"], input[name="publishedOn"]') ?? [])].some((i) => i.value.trim());
    if (filled) toast({ title: "It looks live. Mark it as published?", action: { label: "Mark as published", onClick: () => setContentStatus(piece.id, "published") } });
  };
  const shown = PLATFORMS.filter((p) => platforms.includes(p));
  // The shared caption has to fit the tightest platform it goes to.
  const sharedLimit = shown.length ? Math.min(...shown.map((p) => CAPTION_LIMIT[p] ?? Infinity)) : undefined;
  const withCta = (text: string) => {
    const missing = ctaLines.filter((l) => !text.includes(l));
    return missing.length ? `${text.trimEnd()}${text.trim() ? "\n\n" : ""}${missing.join("\n")}` : text;
  };

  return (
    <ActionForm action={savePublish} successText="Publishing saved" onSuccess={() => { setDirty(false); offerPublished(); }} className="space-y-8">
      <input type="hidden" name="id" value={piece.id} />
      <div ref={fields} onChange={() => setDirty(true)} className="space-y-8">
        <fieldset>
          <legend className="heading mb-3">Platforms</legend>
          <div className="space-y-2">
            {PLATFORMS.map((p) => {
              const on = platforms.includes(p);
              return (
                <div key={p} className="flex flex-wrap items-center gap-2">
                  <label className="flex min-h-11 w-40 shrink-0 cursor-pointer items-center gap-2 text-[14px]">
                    <input
                      type="checkbox"
                      name="platforms"
                      value={p}
                      checked={on}
                      onChange={(e) => setPlatforms((cur) => (e.target.checked ? [...cur, p] : cur.filter((x) => x !== p)))}
                      className="size-4 accent-(--primary)"
                    />
                    {p}
                    {piece.links[p] && <span className="rounded-full bg-good-soft px-1.5 text-[11px] font-medium text-good">Posted</span>}
                  </label>
                  {on && (
                    <input name={`link:${p}`} type="url" defaultValue={piece.links[p] ?? ""} placeholder="Post link, once it’s live" aria-label={`${p} post link`} className="input min-w-0 flex-1 basis-56" />
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="heading mb-3">When</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="p-date" className="label">Scheduled for</label>
              <input id="p-date" name="scheduledFor" type="date" defaultValue={piece.scheduledFor ?? ""} className="input" />
            </div>
            <div>
              <label htmlFor="p-time" className="label">At</label>
              <input id="p-time" name="scheduledTime" type="time" defaultValue={piece.scheduledTime ?? ""} className="input" />
            </div>
            <div>
              <label htmlFor="p-pub" className="label">Published on</label>
              <input id="p-pub" name="publishedOn" type="date" defaultValue={piece.publishedOn ?? ""} className="input" />
            </div>
          </div>
        </fieldset>

        <fieldset>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <legend className="heading">Caption</legend>
            <div role="radiogroup" aria-label="Caption" className="inline-flex rounded-lg bg-tint p-0.5 text-[13px]">
              {[
                ["shared", "Same everywhere"],
                ["per_platform", "One per platform"],
              ].map(([v, l]) => (
                <label key={v} className="cursor-pointer rounded-md px-2.5 py-1.5 has-checked:bg-surface has-checked:font-medium has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-primary pointer-coarse:py-2.5">
                  <input type="radio" name="captionMode" value={v} checked={mode === v} onChange={() => setMode(v)} className="sr-only" />
                  {l}
                </label>
              ))}
            </div>
          </div>

          {mode === "shared" || !shown.length ? (
            <div>
              <textarea
                name="caption"
                dir="auto"
                rows={6}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                aria-label="Caption"
                placeholder="What the post says under the video. Your CTA lines can go at the end."
                className="input leading-relaxed"
              />
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1">
                  {ctaLines.length > 0 && (
                    <button type="button" onClick={() => { setCaption(withCta(caption)); setDirty(true); }} className="btn btn-ghost btn-sm">
                      <ListPlus size={14} aria-hidden /> Add CTA lines
                    </button>
                  )}
                  {caption && <CopyButton value={caption} label="Copy caption" />}
                </div>
                <Counter length={caption.length} limit={sharedLimit} />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <input type="hidden" name="caption" value={caption} />
              {shown.map((p) => {
                const value = captions[p] ?? "";
                const set = (v: string) => {
                  setCaptions((c) => ({ ...c, [p]: v }));
                  setDirty(true);
                };
                return (
                  <div key={p}>
                    <label htmlFor={`cap-${p}`} className="label">{p}</label>
                    <textarea id={`cap-${p}`} name={`caption:${p}`} dir="auto" rows={p === "LinkedIn" ? 7 : 4} value={value} onChange={(e) => set(e.target.value)} className="input leading-relaxed" />
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex gap-1">
                        {!value && caption && (
                          <button type="button" onClick={() => set(caption)} className="btn btn-ghost btn-sm">Start from the shared caption</button>
                        )}
                        {ctaLines.length > 0 && (
                          <button type="button" onClick={() => set(withCta(value))} className="btn btn-ghost btn-sm">
                            <ListPlus size={14} aria-hidden /> Add CTA lines
                          </button>
                        )}
                        {value && <CopyButton value={value} label="Copy" />}
                      </div>
                      <Counter length={value.length} limit={CAPTION_LIMIT[p]} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </fieldset>

        <fieldset className="space-y-4">
          <legend className="heading mb-3">Production</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="p-audio" className="label">Audio or music</label>
              <input id="p-audio" name="audio" dir="auto" defaultValue={piece.audio ?? ""} placeholder="Trending sound, voice only…" className="input" />
            </div>
            <div>
              <label htmlFor="p-collab" className="label">Tag or collab with</label>
              <input id="p-collab" name="collab" dir="auto" defaultValue={piece.collab ?? ""} placeholder="@account" className="input" />
            </div>
          </div>
          <div>
            <label htmlFor="p-screen" className="label">On-screen text</label>
            <textarea id="p-screen" name="onScreenText" dir="auto" rows={2} defaultValue={piece.onScreenText ?? ""} placeholder="The title on the first frame, the captions you burn in" className="input" />
          </div>
          <div>
            <label htmlFor="p-notes" className="label">Notes</label>
            <textarea id="p-notes" name="notes" dir="auto" rows={3} defaultValue={piece.notes ?? ""} placeholder="Anything else for the shoot or the edit" className="input" />
          </div>
        </fieldset>
      </div>

      <div className="sticky bottom-(--tabs-h) z-10 -mx-1 flex justify-end bg-paper/90 px-1 py-2 backdrop-blur md:bottom-0">
        <SubmitButton pendingText="Saving…" className={dirty ? "btn btn-primary" : "btn text-muted"}>{dirty ? "Save" : "Saved"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

/** What to film: a checklist, saved as it's ticked. */
export function ShotList({ id, initial }: { id: string; initial: ShotItem[] }) {
  const [items, setItems] = useState(initial);
  const [draft, setDraft] = useState("");
  const [, start] = useTransition();
  const toast = useToast();
  const save = (next: ShotItem[], title: string) => {
    setItems(next);
    start(async () => {
      await saveShotList(id, next);
      toast({ title });
    });
  };
  const done = items.filter((i) => i.done).length;

  return (
    <div>
      {items.length > 0 && (
        <p className="num mb-2 text-[13px] text-muted">{done} of {items.length} filmed</p>
      )}
      <ul className="mb-2">
        {items.map((it, i) => (
          <li key={i} className="group flex min-h-11 items-center gap-2.5 border-b border-line last:border-b-0">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={it.done}
                onChange={() => save(items.map((x, j) => (j === i ? { ...x, done: !x.done } : x)), it.done ? "Shot unticked" : "Shot filmed")}
                className="size-4 accent-(--primary)"
              />
              <span dir="auto" className={`text-[14px] ${it.done ? "text-faint line-through" : ""}`}>{it.text}</span>
            </label>
            <button type="button" aria-label={`Remove “${it.text}”`} onClick={() => save(items.filter((_, j) => j !== i), "Shot removed")} className="icon-btn hit reveal">
              <X size={14} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          save([...items, { text: draft.trim(), done: false }], "Shot added");
          setDraft("");
        }}
        className="flex gap-2"
      >
        <input value={draft} onChange={(e) => setDraft(e.target.value)} dir="auto" placeholder="Close-up of the code, screen recording, B-roll…" aria-label="New shot" className="input" />
        <button className="btn shrink-0" disabled={!draft.trim()}><Plus size={15} aria-hidden /> Add</button>
      </form>
    </div>
  );
}

/** Picks the cover among the piece's own images. */
export function CoverPicker({ id, current, images }: { id: string; current: string | null; images: { id: string; name: string }[] }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  if (!images.length) return <p className="text-[13.5px] text-muted">Add an image to Files above, then pick it here.</p>;
  const pick = (attachmentId: string | null) =>
    start(async () => {
      await setCover(id, attachmentId);
      toast({ title: attachmentId ? "Cover set" : "Cover removed" });
    });
  return (
    <div className="flex flex-wrap gap-2">
      {images.map((img) => {
        const on = img.id === current;
        return (
          <button
            key={img.id}
            type="button"
            disabled={pending}
            aria-pressed={on}
            aria-label={on ? `${img.name}, the cover` : `Use ${img.name} as the cover`}
            onClick={() => pick(on ? null : img.id)}
            className={`relative size-20 overflow-hidden rounded-lg border-2 ${on ? "border-primary" : "border-transparent hover:border-line"}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/files/${img.id}?v=thumb`} alt="" className="size-full object-cover" />
            {on && (
              <span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-primary text-on-primary">
                <Check size={12} aria-hidden />
              </span>
            )}
          </button>
        );
      })}
      {current && (
        <button type="button" onClick={() => pick(null)} disabled={pending} className="flex size-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line text-[12px] text-muted hover:text-ink">
          <ImageOff size={16} aria-hidden /> No cover
        </button>
      )}
    </div>
  );
}
