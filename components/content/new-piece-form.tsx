"use client";

import { addPiece } from "@/app/actions/content";
import { FORMATS, PLATFORMS } from "@/lib/content";
import { ActionForm, SubmitButton } from "../action-form";

export type TemplateOption = { id: string; name: string; kind: string };

/** A piece with everything known up front: format, platforms, a date, a template to start from. */
export function NewPieceForm({
  pillars,
  series,
  templates,
  date,
}: {
  pillars: string[];
  series: string[];
  templates: TemplateOption[];
  date?: string;
}) {
  return (
    <ActionForm action={addPiece} successText="Piece added" resetOnSuccess className="space-y-4">
      <div>
        <label htmlFor="np-title" className="label">Title</label>
        <input id="np-title" name="title" dir="auto" required className="input" autoFocus />
      </div>
      <div>
        <label htmlFor="np-hook" className="label">Hook</label>
        <input id="np-hook" name="hook" dir="auto" className="input" />
      </div>
      <fieldset>
        <legend className="label">Format</legend>
        <div className="flex flex-wrap gap-1.5">
          {FORMATS.map((f) => (
            <label key={f} className="flex min-h-10 cursor-pointer items-center rounded-lg border border-line px-3 text-[13.5px] has-checked:border-primary has-checked:bg-tint has-checked:font-medium has-focus-visible:ring-2 has-focus-visible:ring-primary">
              <input type="radio" name="format" value={f} defaultChecked={f === "Reel"} className="sr-only" />
              {f}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="label">Platforms</legend>
        <div className="flex flex-wrap gap-x-4">
          {PLATFORMS.map((p) => (
            <label key={p} className="flex min-h-11 cursor-pointer items-center gap-2 text-[14px]">
              <input type="checkbox" name="platforms" value={p} defaultChecked={p === "Instagram"} className="size-4 accent-(--primary)" />
              {p}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="np-pillar" className="label">Pillar</label>
          <input id="np-pillar" name="pillar" list="np-pillars" className="input" />
          <datalist id="np-pillars">{pillars.map((p) => <option key={p} value={p} />)}</datalist>
        </div>
        <div>
          <label htmlFor="np-series" className="label">Series</label>
          <input id="np-series" name="series" list="np-series-list" className="input" />
          <datalist id="np-series-list">{series.map((s) => <option key={s} value={s} />)}</datalist>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="np-date" className="label">Scheduled for</label>
          <input id="np-date" name="scheduledFor" type="date" defaultValue={date ?? ""} className="input" />
        </div>
        {templates.length > 0 && (
          <div>
            <label htmlFor="np-template" className="label">Start from</label>
            <select id="np-template" name="templateId" defaultValue="" className="input">
              <option value="">Blank</option>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.kind === "cta_set" ? " (CTAs)" : ""}</option>)}
            </select>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[14px]">
          <input type="checkbox" name="open" defaultChecked className="size-4 accent-(--primary)" /> Open it after
        </label>
        <SubmitButton pendingText="Adding…">Add piece</SubmitButton>
      </div>
    </ActionForm>
  );
}
