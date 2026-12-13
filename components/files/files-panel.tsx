"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { openUpgrade } from "../billing/open-upgrade";
import Link from "next/link";
import { Check, CircleAlert, CloudUpload, RotateCw, X } from "lucide-react";
import { FILE_ACCEPT, formatBytes, type FileTarget } from "@/lib/files";
import { ColumnHeader } from "../ui/column-header";
import { useUploads, type Upload } from "./use-uploads";

const TYPES = ["PDF", "Word", "Excel", "PowerPoint", "Images", "ZIP"];

/** What the empty zone asks for, worded for the record it sits on. */
export type DropCopy = { drop: string; add: string; types?: string[] };

const CLIENT_COPY: DropCopy = {
  drop: "Drop the client’s files here",
  add: "Add the client’s files",
};

/**
 * The Files column: a drop zone that's always there (large while empty, one
 * line once files exist), the uploads in flight under it, then the files.
 * The whole column takes drops; the zone also opens the file picker.
 */
export function FilesPanel({
  target,
  count,
  configured,
  empty,
  copy = CLIENT_COPY,
  hideHeader = false,
  children,
}: {
  target: FileTarget;
  /** Files shown, the record's own and those under it. */
  count: number;
  configured: boolean;
  empty: string;
  copy?: DropCopy;
  /** When a dialog title already names the files. */
  hideHeader?: boolean;
  /** The lists, rendered on the server. */
  children: ReactNode;
}) {
  const headingId = useId();
  const { items, add, retry, dismiss } = useUploads(target);
  const [over, setOver] = useState(false);
  // dragenter/leave fire for every child; count them so the highlight doesn't flicker.
  const depth = useRef(0);
  const hasFiles = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");

  return (
    <section
      aria-labelledby={headingId}
      className="@container"
      onDragEnter={(e) => {
        if (!configured || !hasFiles(e)) return;
        e.preventDefault();
        depth.current++;
        setOver(true);
      }}
      onDragOver={(e) => {
        if (configured && hasFiles(e)) e.preventDefault();
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setOver(false);
      }}
      onDrop={(e) => {
        if (!configured || !hasFiles(e)) return;
        e.preventDefault();
        depth.current = 0;
        setOver(false);
        add(e.dataTransfer.files);
      }}
      onPaste={(e) => {
        if (configured && e.clipboardData.files.length) {
          e.preventDefault();
          add(e.clipboardData.files);
        }
      }}
    >
      {hideHeader ? <h2 id={headingId} className="sr-only">Files</h2> : <ColumnHeader id={headingId} title="Files" count={count} />}
      {!configured ? (
        <NotConnected />
      ) : (
        <div className="space-y-4">
          <DropZone big={count === 0} over={over} empty={empty} copy={copy} onFiles={add} />
          {items.length > 0 && <Queue items={items} retry={retry} dismiss={dismiss} />}
          {count > 0 && children}
        </div>
      )}
    </section>
  );
}

function DropZone({ big, over, empty, copy, onFiles }: { big: boolean; over: boolean; empty: string; copy: DropCopy; onFiles: (files: FileList) => void }) {
  const inputId = useId();
  const input = (
    <input
      id={inputId}
      type="file"
      multiple
      accept={FILE_ACCEPT}
      className="peer sr-only"
      onChange={(e) => {
        if (e.target.files?.length) onFiles(e.target.files);
        e.target.value = "";
      }}
    />
  );
  const frame = `group relative flex cursor-pointer border-2 border-dashed transition-[border-color,background-color] duration-150 has-[:focus-visible]:border-primary has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-primary/20 motion-reduce:transition-none ${
    over ? "border-primary bg-primary/[0.07]" : "border-line-strong hover:border-primary/60 hover:bg-tint/50"
  }`;
  const glyph = (size: string, icon: number) => (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center bg-tint text-primary transition-transform duration-200 motion-reduce:transition-none ${size} ${
        over ? "-translate-y-0.5 scale-105 bg-primary text-on-primary" : "group-hover:-translate-y-0.5"
      }`}
    >
      <CloudUpload size={icon} />
    </span>
  );

  if (!big) {
    return (
      <label htmlFor={inputId} className={`${frame} min-h-16 items-center gap-3 rounded-xl px-3.5 py-2.5`}>
        {input}
        {glyph("size-10 rounded-xl", 18)}
        <span className="min-w-0 flex-1">
          <span className="block font-medium">
            {over ? (
              "Release to upload"
            ) : (
              <>
                <span className="pointer-coarse:hidden">Drop files or </span>
                <span className="text-primary underline-offset-2 group-hover:underline pointer-coarse:no-underline">
                  <span className="pointer-coarse:hidden">browse</span>
                  <span className="hidden pointer-coarse:inline">Add files</span>
                </span>
              </>
            )}
          </span>
          <span className="block truncate text-[12.5px] text-muted">{copy.types ? copy.types.join(", ") : "PDF, Word, Excel, images"} · up to 25 MB · private to you</span>
        </span>
        <kbd className="hidden shrink-0 rounded-md border border-line bg-surface px-1.5 py-0.5 text-[11px] text-faint @md:inline max-sm:hidden pointer-coarse:hidden">Ctrl V</kbd>
      </label>
    );
  }

  return (
    <label htmlFor={inputId} className={`${frame} flex-col items-center rounded-2xl px-5 py-10 text-center`}>
      {input}
      {glyph("size-14 rounded-2xl", 24)}
      <span className="mt-4 font-display text-[16px] font-semibold">
        {over ? "Release to upload" : <><span className="pointer-coarse:hidden">{copy.drop}</span><span className="hidden pointer-coarse:inline">{copy.add}</span></>}
      </span>
      <span className="mt-1 max-w-sm text-[13.5px] text-muted">
        <span className="pointer-coarse:hidden">
          or <span className="font-medium text-primary underline-offset-2 group-hover:underline">browse your computer</span>.{" "}
        </span>
        <span className="hidden font-medium text-primary pointer-coarse:inline">Tap to choose. </span>
        {empty}
      </span>
      <span className="mt-4 flex flex-wrap justify-center gap-1.5" aria-hidden>
        {(copy.types ?? TYPES).map((t) => (
          <span key={t} className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[12px] font-medium text-muted">
            {t}
          </span>
        ))}
      </span>
      <span className="mt-3 text-[12px] text-faint">Up to 25 MB each · private to you · paste a screenshot with Ctrl V</span>
    </label>
  );
}

/** Uploads in flight: progress, then a check; failures stay with their reason. */
function Queue({ items, retry, dismiss }: { items: Upload[]; retry: (key: string) => void; dismiss: (key: string) => void }) {
  return (
    <ul aria-label="Uploads" aria-live="polite" className="space-y-1.5">
      {items.map((u) => (
        <li
          key={u.key}
          className={`flex items-center gap-3 rounded-xl border px-3 py-2 transition-opacity duration-300 ${
            u.state === "failed" ? "border-late/30 bg-late-soft/40" : u.state === "done" ? "border-good/30 bg-good-soft/40" : "border-line bg-surface"
          }`}
        >
          <span
            aria-hidden
            className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${
              u.state === "failed" ? "bg-late-soft text-late" : u.state === "done" ? "bg-good-soft text-good" : "bg-tint text-primary"
            }`}
          >
            {u.state === "failed" ? <CircleAlert size={15} /> : u.state === "done" ? <Check size={15} /> : <CloudUpload size={15} className="animate-pulse motion-reduce:animate-none" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <p className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{u.file.name}</p>
              <span className="num shrink-0 text-[12px] text-muted">
                {u.state === "uploading" ? `${Math.round(u.progress * 100)}%` : u.state === "done" ? "Added" : u.state === "queued" ? "Waiting" : formatBytes(u.file.size)}
              </span>
            </div>
            {u.state === "failed" ? (
              <p className="text-[12.5px] text-late">
                {u.error}
                {u.upgrade ? (
                  <button type="button" onClick={() => openUpgrade(u.error ?? undefined)} className="ml-1.5 cursor-pointer font-semibold text-primary hover:underline">
                    {t("limits.upgrade")}
                  </button>
                ) : null}
              </p>
            ) : (
              <div
                role="progressbar"
                aria-label={`Uploading ${u.file.name}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(u.progress * 100)}
                className="mt-1.5 h-1 overflow-hidden rounded-full bg-tint"
              >
                <div
                  className={`h-full rounded-full transition-[width] duration-200 ${u.state === "done" ? "bg-good" : "bg-primary"}`}
                  style={{ width: `${Math.max(u.state === "queued" ? 0 : 4, u.progress * 100)}%` }}
                />
              </div>
            )}
          </div>
          {u.state === "failed" && (
            <div className="flex shrink-0 items-center">
              {u.retryable && (
                <button type="button" className="icon-btn hit" aria-label={`Retry ${u.file.name}`} onClick={() => retry(u.key)}>
                  <RotateCw size={15} aria-hidden />
                </button>
              )}
              <button type="button" className="icon-btn hit" aria-label={`Dismiss ${u.file.name}`} onClick={() => dismiss(u.key)}>
                <X size={15} aria-hidden />
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Uploads have nowhere to go: AliOS storage is off on this server and the workspace has no bucket of its own. */
function NotConnected() {
  return (
    <div className="flex flex-col items-center rounded-2xl border-2 border-dashed border-line px-5 py-10 text-center">
      <span aria-hidden className="flex size-14 items-center justify-center rounded-2xl bg-sunken text-faint">
        <CloudUpload size={24} />
      </span>
      <p className="mt-4 font-display text-[16px] font-semibold">{t("storageSettings.unavailableTitle")}</p>
      <p className="mt-1 max-w-sm text-[13.5px] text-muted">{t("storageSettings.unavailablePanel")}</p>
      <Link href="/settings/storage" className="btn btn-sm mt-4">{t("storageSettings.open")}</Link>
    </div>
  );
}
