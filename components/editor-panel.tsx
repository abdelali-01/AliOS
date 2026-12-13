"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ChainedCommands } from "@tiptap/react";
import { Banknote, CalendarClock, ChevronDown, Heading as HeadingIcon, ListOrdered, LoaderCircle, PenLine, Receipt, RefreshCw, Search, Signature, StickyNote, Sigma, Table, Users, type LucideIcon } from "lucide-react";
import { BLOCK_LABELS, INVOICE_BLOCK_LABELS, INVOICE_BLOCK_TYPES, type InvoiceBlockType } from "@/lib/blocks";
import { SIGNATURE_DEFAULTS, type Signing } from "@/lib/tiptap-blocks";
import { INVOICE_VARIABLE_GROUP, VARIABLE_GROUPS } from "@/lib/variables";

export type PreviewOptions = {
  title: string;
  /** The deal to fill from. Templates may switch between deals and sample data. */
  dealId?: string | null;
  deals?: { id: string; title: string }[];
  /** True for templates, whose {{…}} still need filling. */
  fill: boolean;
  draft?: boolean;
  /** An invoice template (P4.2): invoice blocks to insert, and the preview is an invoice. */
  invoice?: boolean;
};

const INVOICE_ICONS: Record<InvoiceBlockType, LucideIcon> = {
  invoiceHeader: HeadingIcon,
  invoiceParties: Users,
  invoiceLines: ListOrdered,
  invoiceTotals: Sigma,
  invoicePayment: Banknote,
  invoiceNotes: StickyNote,
};

/** Runs an insert at the cursor without moving the page (see RichEditor). */
export type Insert = (build: (chain: ChainedCommands) => ChainedCommands) => void;

type Tab = "insert" | "preview";

/**
 * The editor's side panel. On wide screens it fills its column; the variables
 * list and the PDF scroll inside it.
 */
export function EditorPanel({
  insert,
  ready,
  json,
  lang,
  mode,
  preview,
  signing,
}: {
  insert: Insert;
  ready: boolean;
  json: string;
  lang: string;
  mode: "template" | "document";
  preview: PreviewOptions;
  signing?: Signing;
}) {
  const [tab, setTab] = useState<Tab>("insert");
  const tabs: { id: Tab; label: string }[] = [
    { id: "insert", label: "Insert" },
    { id: "preview", label: "PDF preview" },
  ];

  return (
    <aside
      aria-label="Editor panel"
      className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface xl:h-full"
    >
      <div role="tablist" aria-label="Panel" className="flex shrink-0 gap-1 border-b border-line p-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`panel-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`min-h-9 flex-1 cursor-pointer rounded-lg px-3 text-[13.5px] font-medium transition-colors ${
              tab === t.id ? "bg-tint text-ink" : "text-muted hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {/* Every tab stays mounted, so switching back never reloads or jumps. */}
      <div id="panel-insert" role="tabpanel" aria-labelledby="panel-tab-insert" hidden={tab !== "insert"} className="min-h-0 flex-1 flex-col data-on:flex" data-on={tab === "insert" ? "" : undefined}>
        <InsertPanel insert={insert} ready={ready} lang={lang} mode={mode} signing={signing} invoice={Boolean(preview.invoice)} />
      </div>
      <div id="panel-preview" role="tabpanel" aria-labelledby="panel-tab-preview" hidden={tab !== "preview"} className="min-h-0 flex-1 flex-col data-on:flex" data-on={tab === "preview" ? "" : undefined}>
        <PreviewPanel active={tab === "preview"} json={json} lang={lang} preview={preview} />
      </div>
    </aside>
  );
}

/** Keeps the editor's focus and selection when a panel button is pressed. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

function InsertPanel({
  insert,
  ready,
  lang,
  mode,
  signing,
  invoice,
}: {
  insert: Insert;
  ready: boolean;
  lang: string;
  mode: "template" | "document";
  signing?: Signing;
  invoice: boolean;
}) {
  const [query, setQuery] = useState("");
  // An invoice template offers its own variables first.
  const variableGroups = invoice ? [INVOICE_VARIABLE_GROUP, ...VARIABLE_GROUPS] : VARIABLE_GROUPS;
  const [open, setOpen] = useState(variableGroups[0].title);
  const signature = SIGNATURE_DEFAULTS[lang === "en" ? "en" : "fr"];
  const blocks: { title: string; hint: string; Icon: LucideIcon; build: Parameters<Insert>[0] }[] = [
    { ...BLOCK_LABELS.parties, Icon: Users, build: (c) => c.insertParties() },
    { ...BLOCK_LABELS.pricing, title: "Pricing", Icon: Receipt, build: (c) => c.insertPricing() },
    { ...BLOCK_LABELS.schedule, title: "Schedule", Icon: CalendarClock, build: (c) => c.insertSchedule() },
    {
      ...BLOCK_LABELS.signatures,
      Icon: Signature,
      // In a document {{…}} is never filled, so the names come in already filled.
      build: (c) =>
        c.insertSignatures(
          mode === "template" ? signature : { ...signature, leftName: signing?.leftName ?? "", rightName: signing?.rightName ?? "" },
        ),
    },
    { title: "Table", hint: "3 × 3 with a header row.", Icon: Table, build: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
  ];
  // Invoice templates (P4.2): the invoice's sections instead of the document blocks.
  if (invoice) {
    blocks.splice(
      0,
      blocks.length,
      ...INVOICE_BLOCK_TYPES.map((type) => ({ ...INVOICE_BLOCK_LABELS[type], Icon: INVOICE_ICONS[type], build: (c: ChainedCommands) => c.insertInvoiceBlock(type) })),
      { title: "Table", hint: "3 × 3 with a header row.", Icon: Table, build: (c: ChainedCommands) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
    );
  }
  // Documents only: your saved signature, dropped wherever the cursor is.
  const ownSignature = mode === "document" ? signing?.ownerSignature ?? null : null;
  if (ownSignature) {
    blocks.splice(4, 0, {
      title: "My signature",
      hint: "Your signature from Profile, placed at the cursor. Drag it anywhere.",
      Icon: PenLine,
      build: (c) => c.insertSignatureImage(ownSignature),
    });
  }

  const q = query.trim().toLowerCase();
  const groups = variableGroups.map((g) => ({
    ...g,
    items: g.items.filter((v) => !q || v.label.toLowerCase().includes(q) || v.key.includes(q)),
  })).filter((g) => g.items.length);

  return (
    <>
      <section aria-labelledby="ins-blocks" className="shrink-0 border-b border-line p-3">
        <h3 id="ins-blocks" className="mb-2 px-1 text-[12px] font-semibold tracking-wide text-muted uppercase">Blocks</h3>
        <ul className="grid grid-cols-2 gap-1.5">
          {blocks.map((b, i) => (
            <li key={b.title} className={i === blocks.length - 1 && blocks.length % 2 ? "col-span-2" : undefined}>
              <button
                type="button"
                disabled={!ready}
                title={b.hint}
                aria-describedby={`blk-${i}`}
                onMouseDown={keepFocus}
                onClick={() => insert(b.build)}
                className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border border-line px-2.5 text-left text-[13px] font-medium transition-colors hover:border-primary/40 hover:bg-tint/60 disabled:opacity-50"
              >
                <b.Icon size={15} aria-hidden className="shrink-0 text-primary" />
                <span className="truncate">{b.title}</span>
                <span id={`blk-${i}`} className="sr-only">{b.hint}</span>
              </button>
            </li>
          ))}
        </ul>
        {mode === "document" && !ownSignature && (
          <p className="mt-2 px-1 text-[12.5px] text-muted">
            <Link href="/settings/profile#signature" className="link">Set your signature in Profile</Link> to place it anywhere in the text.
          </p>
        )}
      </section>

      {mode === "template" && (
        <section aria-labelledby="ins-vars" className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 px-4 pt-3">
            <h3 id="ins-vars" className="mb-2 text-[12px] font-semibold tracking-wide text-muted uppercase">Variables</h3>
            <label className="relative block">
              <span className="sr-only">Search variables</span>
              <Search size={15} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search variables" className="input pl-9" />
            </label>
          </div>
          {/* The only part of the panel allowed to scroll, and only if it must. */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
            {groups.length === 0 && <p className="px-2 text-[13px] text-faint">No variable matches “{query}”.</p>}
            {groups.map((g) => {
              const expanded = Boolean(q) || open === g.title;
              return (
                <div key={g.title}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={`vars-${g.title}`}
                    onMouseDown={keepFocus}
                    onClick={() => setOpen(expanded && !q ? "" : g.title)}
                    className="flex min-h-10 w-full cursor-pointer items-center justify-between rounded-lg px-2 text-[13px] font-semibold hover:bg-tint"
                  >
                    {g.title}
                    <span className="flex items-center gap-1.5 text-[12px] font-normal text-faint">
                      {g.items.length}
                      <ChevronDown size={14} aria-hidden className={`transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`} />
                    </span>
                  </button>
                  {expanded && (
                    <ul id={`vars-${g.title}`} className="pb-1">
                      {g.items.map((v) => (
                        <li key={v.key}>
                          <button
                            type="button"
                            disabled={!ready}
                            title={`${v.sample}${v.block ? " (on its own line)" : ""}`}
                            onMouseDown={keepFocus}
                            onClick={() =>
                              insert((c) =>
                                v.block
                                  ? c.insertContent({ type: "paragraph", content: [{ type: "text", text: `{{${v.key}}}` }] })
                                  : c.insertContent(`{{${v.key}}}`),
                              )
                            }
                            className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2 text-left hover:bg-tint"
                          >
                            <span className="truncate text-[13px]">{v.label}</span>
                            <code className="var-chip shrink-0 text-[11px]">{v.key}</code>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}

function PreviewPanel({ active, json, lang, preview }: { active: boolean; json: string; lang: string; preview: PreviewOptions }) {
  const [dealId, setDealId] = useState(preview.dealId ?? "");
  const [url, setUrl] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  // The last request that finished, and how. Loading = the inputs moved on since.
  const [done, setDone] = useState<{ key: string; ok: boolean } | null>(null);
  const urlRef = useRef<string | null>(null);
  const key = JSON.stringify([json, lang, dealId, preview.title, preview.fill, preview.draft, nonce]);
  const state = done?.key !== key ? "loading" : done.ok ? "ready" : "error";

  // Re-render the PDF a moment after you stop typing, only while it's on screen.
  useEffect(() => {
    if (!active || done?.key === key) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/pdf/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: JSON.parse(json), language: lang, title: preview.title, dealId: dealId || undefined, fill: preview.fill, draft: preview.draft, invoice: preview.invoice }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        const next = URL.createObjectURL(await res.blob());
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = next;
        setUrl(next);
        setDone({ key, ok: true });
      } catch {
        if (!controller.signal.aborted) setDone({ key, ok: false });
      }
    }, done ? 1200 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // `key` covers every input below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active]);

  useEffect(() => () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
      <div className="flex shrink-0 items-end gap-2">
        {preview.deals ? (
          <label className="min-w-0 flex-1">
            <span className="label">Fill with</span>
            <select value={dealId} onChange={(e) => setDealId(e.target.value)} className="input">
              <option value="">Sample client (Le Jardin)</option>
              {preview.deals.map((d) => (
                <option key={d.id} value={d.id}>{d.title}</option>
              ))}
            </select>
          </label>
        ) : (
          <p className="flex-1 text-[12.5px] text-muted">Exactly what “Open as PDF” gives, including unsaved changes.</p>
        )}
        <button type="button" onClick={() => setNonce((n) => n + 1)} aria-label="Refresh preview" title="Refresh preview" className="icon-btn size-10">
          <RefreshCw size={15} aria-hidden className={state === "loading" && active ? "animate-spin motion-reduce:animate-none" : ""} />
        </button>
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {!active ? "" : state === "loading" ? "Updating preview" : state === "error" ? "Preview failed" : "Preview updated"}
      </p>
      {/* Fills the panel exactly: only the PDF scrolls. Below xl it gets its own height. */}
      <div className="relative h-[75vh] overflow-hidden rounded-lg border border-line bg-sunken xl:h-auto xl:min-h-0 xl:flex-1">
        {url && <iframe src={`${url}#toolbar=0&navpanes=0&view=FitH`} title="PDF preview" className="absolute inset-0 size-full border-0" />}
        {state === "loading" && !url && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-muted">
            <LoaderCircle size={16} aria-hidden className="animate-spin motion-reduce:animate-none" /> Rendering the PDF…
          </div>
        )}
        {state === "error" && (
          <div className="absolute inset-x-3 top-3 rounded-lg bg-late-soft px-3 py-2 text-[13px] font-medium text-late">
            The preview couldn&apos;t be made. Check your connection and refresh.
          </div>
        )}
      </div>
    </div>
  );
}
