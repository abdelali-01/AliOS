"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileUp } from "lucide-react";
import { importContent, type ImportRow } from "@/app/actions/content";
import { CONTENT_STATUS_LABEL, statusFromText } from "@/lib/content";
import { useToast } from "../ui/toaster";

/** RFC 4180-ish CSV: quoted fields, escaped quotes, newlines inside quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim()));
}

const FIELDS: { key: keyof ImportRow; label: string; guess: RegExp }[] = [
  { key: "title", label: "Title", guess: /^(name|title|titre|idea|idée)$/i },
  { key: "hook", label: "Hook", guess: /hook|accroche/i },
  { key: "status", label: "Status", guess: /status|statut|stage|état/i },
  { key: "pillar", label: "Pillar", guess: /pillar|category|catégorie|tags?|topic|thème/i },
  { key: "platforms", label: "Platforms", guess: /platform|plateforme|channel|réseau/i },
  { key: "date", label: "Date", guess: /date|publish|posted|schedule/i },
  { key: "script", label: "Script", guess: /script|body|content|texte/i },
];

export function NotionImporter() {
  const router = useRouter();
  const toast = useToast();
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Partial<Record<keyof ImportRow, number>>>({});
  const [pending, start] = useTransition();
  const header = rows[0] ?? [];
  const data = rows.slice(1);

  const mapped: ImportRow[] = useMemo(
    () =>
      data.map((r) => {
        const out: ImportRow = { title: "" };
        for (const f of FIELDS) {
          const col = mapping[f.key];
          if (col !== undefined && col >= 0) out[f.key] = r[col] ?? "";
        }
        return out;
      }).filter((r) => r.title.trim()),
    [data, mapping],
  );

  const onFile = async (file: File) => {
    const parsed = parseCsv(await file.text());
    setFileName(file.name);
    setRows(parsed);
    const head = parsed[0] ?? [];
    const guess: Partial<Record<keyof ImportRow, number>> = {};
    for (const f of FIELDS) {
      const i = head.findIndex((h) => f.guess.test(h.trim()));
      if (i >= 0 && !Object.values(guess).includes(i)) guess[f.key] = i;
    }
    if (guess.title === undefined && head.length) guess.title = 0;
    setMapping(guess);
  };

  return (
    <div className="space-y-8">
      <ol className="list-decimal space-y-1.5 pl-5 text-muted">
        <li>In Notion, open your content database and choose ••• → Export → Markdown &amp; CSV.</li>
        <li>Unzip it and pick the <span className="font-medium text-ink">.csv</span> file below.</li>
        <li>Check which column goes where, then import. Nothing changes in Notion.</li>
      </ol>

      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-surface px-6 py-10 text-center transition-colors hover:border-primary hover:bg-tint/50">
        <FileUp size={26} aria-hidden className="text-primary" />
        <span className="font-semibold">{fileName || "Choose a CSV file"}</span>
        <span className="text-[13px] text-muted">{fileName ? `${data.length} rows found` : "Exported from Notion, Google Sheets or Excel"}</span>
        <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      </label>

      {header.length > 0 && (
        <>
          <section aria-labelledby="map-h">
            <h2 id="map-h" className="heading mb-3">Match the columns</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {FIELDS.map((f) => (
                <div key={f.key}>
                  <label htmlFor={`map-${f.key}`} className="label">{f.label}{f.key === "title" ? " (required)" : ""}</label>
                  <select
                    id={`map-${f.key}`}
                    value={mapping[f.key] ?? -1}
                    onChange={(e) => setMapping((m) => ({ ...m, [f.key]: Number(e.target.value) }))}
                    className="input"
                  >
                    <option value={-1}>Not imported</option>
                    {header.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </section>

          <section aria-labelledby="preview-h">
            <h2 id="preview-h" className="heading mb-3">Preview <span className="num text-[14px] font-normal text-muted">{mapped.length} pieces</span></h2>
            <div className="sheet overflow-x-auto">
              <table className="w-full text-left text-[13.5px]">
                <thead className="border-b border-line text-[13px] text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Title</th>
                    <th className="px-3 py-2 font-medium">Becomes</th>
                    <th className="px-3 py-2 font-medium">Pillar</th>
                    <th className="px-3 py-2 font-medium">Hook</th>
                  </tr>
                </thead>
                <tbody>
                  {mapped.slice(0, 6).map((r, i) => (
                    <tr key={i} className="border-b border-line last:border-b-0">
                      <td className="px-3 py-2 font-medium" dir="auto">{r.title}</td>
                      <td className="px-3 py-2">{CONTENT_STATUS_LABEL[statusFromText(r.status)]}</td>
                      <td className="px-3 py-2 text-muted">{r.pillar}</td>
                      <td className="max-w-64 truncate px-3 py-2 text-muted" dir="auto">{r.hook}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <button
            type="button"
            disabled={!mapped.length || pending}
            onClick={() =>
              start(async () => {
                const { imported } = await importContent(mapped);
                toast({ title: `Imported ${imported} pieces` });
                router.push("/content");
              })
            }
            className="btn btn-primary"
          >
            {pending ? "Importing…" : `Import ${mapped.length} pieces`}
          </button>
        </>
      )}
    </div>
  );
}
