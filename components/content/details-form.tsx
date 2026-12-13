"use client";

import { useState } from "react";
import { saveDetails } from "@/app/actions/content";
import { CONTENT_LANGUAGES, FORMATS } from "@/lib/content";
import { useUnsavedChanges } from "@/lib/hooks/use-unsaved-changes";
import { ActionForm, SubmitButton } from "../action-form";

/** The piece's title, format, language, pillar and series. Says "Saved" until something changes, like the script and Publish forms. */
export function DetailsForm({
  piece,
  pillars,
  series,
}: {
  piece: { id: string; title: string; format: string; language: string; pillar: string | null; series: string | null };
  pillars: string[];
  series: string[];
}) {
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);
  return (
    <ActionForm action={saveDetails} successText="Details saved" onSuccess={() => setDirty(false)} className="space-y-4">
      <input type="hidden" name="id" value={piece.id} />
      <div onChange={() => setDirty(true)} className="space-y-4">
        <div>
          <label htmlFor="c-title" className="label">Title</label>
          <input id="c-title" name="title" dir="auto" required defaultValue={piece.title} className="input" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="c-format" className="label">Format</label>
            <select id="c-format" name="format" defaultValue={piece.format} className="input">
              {FORMATS.map((f) => <option key={f}>{f}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="c-lang" className="label">Language</label>
            <select id="c-lang" name="language" defaultValue={piece.language} className="input">
              {CONTENT_LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="c-pillar" className="label">Pillar</label>
          <input id="c-pillar" name="pillar" list="c-pillars" defaultValue={piece.pillar ?? ""} className="input" />
          <datalist id="c-pillars">{pillars.map((p) => <option key={p} value={p} />)}</datalist>
        </div>
        <div>
          <label htmlFor="c-series" className="label">Series</label>
          <input id="c-series" name="series" list="c-series-list" defaultValue={piece.series ?? ""} placeholder="Next.js tips, Freelance diaries…" className="input" />
          <datalist id="c-series-list">{series.map((s) => <option key={s} value={s} />)}</datalist>
        </div>
      </div>
      <SubmitButton pendingText="Saving…" className={dirty ? "btn btn-primary" : "btn text-muted"}>{dirty ? "Save details" : "Saved"}</SubmitButton>
    </ActionForm>
  );
}
