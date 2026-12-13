"use client";

import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { addCta, quickResource, updateCta } from "@/app/actions/content";
import { CTA_TYPES, DEFAULT_TRIGGER_TOOL, DM_CTA_TYPES, RESOURCE_KINDS, TRIGGER_TOOLS, ctaHas, ctaType, type ResourceKind } from "@/lib/content";
import type { PieceCta } from "@/lib/data-content";
import { ActionForm, SubmitButton } from "../action-form";
import { useToast } from "../ui/toaster";
import { CtaIcon } from "./cta-icon";

export type ResourceOption = { id: string; title: string; kind: string; url: string | null };
export type PieceOption = { id: string; title: string };

/**
 * Adds or edits one call to action. The type is picked from a grid of tiles,
 * then only the fields that type needs are shown.
 */
export function CtaForm({
  pieceId,
  cta,
  resources,
  pieces,
  isFirst,
}: {
  pieceId: string;
  cta?: PieceCta;
  resources: ResourceOption[];
  pieces: PieceOption[];
  isFirst: boolean;
}) {
  const [type, setType] = useState<string>(cta?.type ?? "comment_keyword");
  const [options, setOptions] = useState(resources);
  const [resourceId, setResourceId] = useState(cta?.resourceId ?? "");
  const [creating, setCreating] = useState(false);
  const t = ctaType(type);
  const has = (f: Parameters<typeof ctaHas>[1]) => ctaHas(type, f);
  const viaDm = DM_CTA_TYPES.includes(type);

  return (
    <ActionForm action={cta ? updateCta : addCta} successText={cta ? "Call to action saved" : "Call to action added"} className="space-y-5">
      <input type="hidden" name={cta ? "id" : "pieceId"} value={cta ? cta.id : pieceId} />
      <fieldset>
        <legend className="label">What do you ask for?</legend>
        <div role="radiogroup" className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {CTA_TYPES.map((o) => (
            <label
              key={o.value}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line px-2.5 py-2 text-[13px] has-checked:border-primary has-checked:bg-tint has-checked:font-medium has-focus-visible:ring-2 has-focus-visible:ring-primary"
            >
              <input type="radio" name="type" value={o.value} checked={type === o.value} onChange={() => setType(o.value)} className="sr-only" />
              <CtaIcon type={o.value} className="shrink-0 text-primary" />
              <span className="leading-tight">{o.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {has("keyword") && (
        <div>
          <label htmlFor="cta-keyword" className="label">Keyword</label>
          <input id="cta-keyword" name="keyword" dir="auto" maxLength={40} defaultValue={cta?.keyword ?? ""} required={type === "comment_keyword"} placeholder="GUIDE" className="input font-semibold uppercase" />
          <p className="hint">The word people {type === "dm" ? "send you" : "comment"}. Keep it one short word.</p>
        </div>
      )}

      <div>
        <label htmlFor="cta-spoken" className="label">Said on camera</label>
        <textarea id="cta-spoken" name="spoken" dir="auto" rows={2} defaultValue={cta?.spoken ?? ""} placeholder={t.hint} className="input" />
        <p className="hint">Becomes the script’s call to action, in order.</p>
      </div>

      {has("resource") && (
        <div>
          <label htmlFor="cta-resource" className="label">What they get</label>
          <div className="flex gap-2">
            <select id="cta-resource" name="resourceId" value={resourceId} onChange={(e) => setResourceId(e.target.value)} className="input">
              <option value="">Nothing to hand out</option>
              {options.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
            </select>
            <button type="button" onClick={() => setCreating((c) => !c)} className="btn shrink-0" aria-expanded={creating}>
              <Plus size={15} aria-hidden /> New
            </button>
          </div>
          {creating && (
            <NewResource
              onCreated={(r) => {
                setOptions((o) => [r, ...o]);
                setResourceId(r.id);
                setCreating(false);
              }}
            />
          )}
        </div>
      )}

      {has("targetUrl") && (
        <div>
          <label htmlFor="cta-url" className="label">Link</label>
          <input id="cta-url" name="targetUrl" type="url" defaultValue={cta?.targetUrl ?? ""} placeholder="https://" className="input" />
        </div>
      )}

      {has("targetPiece") && (
        <div>
          <label htmlFor="cta-piece" className="label">Which post</label>
          <select id="cta-piece" name="targetPieceId" defaultValue={cta?.targetPieceId ?? ""} className="input">
            <option value="">Pick a post</option>
            {pieces.filter((p) => p.id !== pieceId).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </div>
      )}

      {has("dmReply") && (
        <div>
          <label htmlFor="cta-dm" className="label">DM reply</label>
          <textarea id="cta-dm" name="dmReply" dir="auto" rows={3} defaultValue={cta?.dmReply ?? ""} placeholder="Here’s the guide 👇 …" className="input" />
          <p className="hint">The message they receive. Paste it into Zamili or send it by hand.</p>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="cta-screen" className="label">On-screen text</label>
          <input id="cta-screen" name="onScreen" dir="auto" maxLength={200} defaultValue={cta?.onScreen ?? ""} placeholder="Comment GUIDE 👇" className="input" />
        </div>
        <div>
          <label htmlFor="cta-caption" className="label">Caption line</label>
          <input id="cta-caption" name="inCaption" dir="auto" maxLength={500} defaultValue={cta?.inCaption ?? ""} placeholder="Comment GUIDE and I’ll DM it" className="input" />
        </div>
      </div>

      {viaDm && (
        <div className="grid items-end gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="cta-tool" className="label">Sent with</label>
            <select id="cta-tool" name="triggerTool" defaultValue={cta?.triggerTool ?? DEFAULT_TRIGGER_TOOL} className="input">
              {TRIGGER_TOOLS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[14px]">
            <input type="checkbox" name="flowReady" defaultChecked={cta?.flowReady ?? false} className="size-4 accent-(--primary)" />
            The automation is set up
          </label>
        </div>
      )}

      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[14px]">
        <input type="checkbox" name="isPrimary" defaultChecked={cta ? cta.isPrimary : isFirst} className="size-4 accent-(--primary)" />
        Main call to action
      </label>

      <div className="flex justify-end">
        <SubmitButton pendingText={cta ? "Saving…" : "Adding…"}>{cta ? "Save" : "Add call to action"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

/** A lead magnet made right from the CTA form: a name, what it is, and its link. Files are added on the Lead magnets page. */
function NewResource({ onCreated }: { onCreated: (r: ResourceOption) => void }) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ResourceKind>("link");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <div className="mt-2 space-y-2 rounded-xl border border-line bg-tint/50 p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_140px]">
        <input aria-label="Lead magnet name" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Next.js starter guide" className="input" />
        <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as ResourceKind)} className="input">
          {RESOURCE_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <input aria-label="Link" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https:// (or upload a file later on the Lead magnets page)" className="input" />
      <div className="flex items-center justify-between gap-2">
        <p aria-live="polite" className="text-[13px] font-medium text-late">{error}</p>
        <button
          type="button"
          disabled={pending || !title.trim()}
          className="btn btn-sm"
          onClick={() =>
            start(async () => {
              const res = await quickResource({ title, kind, url });
              if ("error" in res) return setError(res.error);
              setError(null);
              toast({ title: `Lead magnet “${res.title}” added` });
              onCreated({ id: res.id, title: res.title, kind, url: url || null });
            })
          }
        >
          {pending ? "Adding…" : "Add lead magnet"}
        </button>
      </div>
    </div>
  );
}
