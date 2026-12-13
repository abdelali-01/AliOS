"use client";

import { useState, useTransition } from "react";
import {
  Download,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  MoreHorizontal,
  Pencil,
  Presentation,
  type LucideIcon,
} from "lucide-react";
import { deleteAttachment, renameAttachment, restoreAttachment, setAttachmentLabel } from "@/app/actions/attachments";
import { FILE_LABEL, FILE_LABELS, fileKind, formatBytes, type FileKind } from "@/lib/files";
import { Menu, MenuItem, MenuLabel, MenuRadioItem, MenuSeparator } from "../ui/menu";
import { Modal } from "../ui/modal";
import { useToast } from "../ui/toaster";
import { UndoDelete } from "../ui/undo-delete";
import { FileBadge } from "./file-badge";
import { Lightbox } from "./lightbox";

/** A file as the page shows it; dates come already worded from the server. */
export type FileItem = {
  id: string;
  name: string;
  label: string;
  bytes: number;
  added: string;
  /** A browser can draw it: the image tiles and the preview show it. */
  preview: boolean;
};

const KIND_ICON: Record<FileKind, LucideIcon> = {
  image: FileImage,
  pdf: FileText,
  sheet: FileSpreadsheet,
  slides: Presentation,
  archive: FileArchive,
  text: FileText,
};

/** Each kind keeps one colour, from the app's own tones, so a PDF reads as a PDF at a glance. */
const KIND_TONE: Record<FileKind, string> = {
  image: "bg-tint text-primary",
  pdf: "bg-late-soft text-late",
  sheet: "bg-good-soft text-good",
  slides: "bg-due-soft text-due",
  archive: "bg-sunken text-muted",
  text: "bg-tint text-primary",
};

const KIND_TAG: Record<FileKind, string> = { image: "IMG", pdf: "PDF", sheet: "XLS", slides: "PPT", archive: "ZIP", text: "DOC" };

const href = (id: string, q = "") => `/api/files/${id}${q}`;

/** A label filter only earns its place once the list is long. */
const FILTER_FROM = 5;

/** Images as tiles, then documents as rows. Each opens on a click; ⋯ renames, relabels or downloads it. */
export function FileList({ files }: { files: FileItem[] }) {
  const [label, setLabel] = useState<string | null>(null);
  const shown = label ? files.filter((f) => f.label === label) : files;
  const images = shown.filter((f) => fileKind(f.name) === "image" && f.preview);
  const docs = shown.filter((f) => !images.includes(f));
  const [viewing, setViewing] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<FileItem | null>(null);
  const present = FILE_LABELS.filter((l) => files.some((f) => f.label === l));

  return (
    <div className="@container">
      {files.length >= FILTER_FROM && present.length > 1 && (
        <div role="group" aria-label="Filter files by label" className="mb-3 flex gap-1 overflow-x-auto [scrollbar-width:none]">
          {[null, ...present].map((l) => {
            const on = label === l;
            return (
              <button
                key={l ?? "all"}
                type="button"
                aria-pressed={on}
                onClick={() => setLabel(l)}
                className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors pointer-coarse:min-h-10 ${
                  on ? "border-primary bg-primary text-on-primary" : "border-line bg-surface text-muted hover:border-primary/40 hover:text-ink"
                }`}
              >
                {l ? FILE_LABEL[l] : "All"}
                <span className={`num text-[11.5px] ${on ? "opacity-80" : "text-faint"}`}>{l ? files.filter((f) => f.label === l).length : files.length}</span>
              </button>
            );
          })}
        </div>
      )}

      {images.length > 0 && (
        <ul className="mb-3 grid grid-cols-2 gap-2.5 @md:grid-cols-3 @2xl:grid-cols-4">
          {images.map((f, i) => (
            <li key={f.id} className="group relative overflow-hidden rounded-xl border border-line bg-tint transition-shadow hover:shadow-(--shadow-pop) focus-within:ring-[3px] focus-within:ring-primary/30">
              <button type="button" onClick={() => setViewing(i)} className="block w-full text-left outline-none after:absolute after:inset-0" aria-label={`View ${f.name}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a signed redirect, not a static asset */}
                <img
                  src={href(f.id, "?v=thumb")}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="aspect-[4/3] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                />
              </button>
              {/* The caption sits on the picture: always on touch, on hover or focus with a mouse. */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end gap-1 bg-gradient-to-t from-[rgb(15_14_26/0.78)] via-[rgb(15_14_26/0.35)] to-transparent px-2.5 pt-8 pb-1.5 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-medium">{f.name}</p>
                  <p className="num text-[11.5px] text-white/75">{formatBytes(f.bytes)}</p>
                </div>
                <div className="pointer-events-auto [&_.icon-btn]:text-white [&_.icon-btn:hover]:bg-white/15">
                  <FileMenu file={f} onRename={() => setRenaming(f)} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {docs.length > 0 && (
        <ul className="space-y-1">
          {docs.map((f) => {
            const kind = fileKind(f.name);
            const Icon = KIND_ICON[kind];
            return (
              <li
                key={f.id}
                className="group relative flex min-h-16 items-center gap-3 rounded-xl border border-transparent px-2.5 py-2 transition-colors hover:border-line hover:bg-surface focus-within:border-primary/50"
              >
                <span aria-hidden className={`relative flex size-10 shrink-0 items-center justify-center rounded-xl ${KIND_TONE[kind]}`}>
                  <Icon size={18} />
                  <span className="absolute -bottom-1 rounded bg-surface px-1 text-[9px] leading-tight font-bold tracking-wide shadow-[0_0_0_1px_var(--line)]">{KIND_TAG[kind]}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <a href={href(f.id)} target="_blank" rel="noreferrer" className="block truncate font-semibold outline-none after:absolute after:inset-0 after:rounded-xl">
                    {f.name}
                  </a>
                  <span className="num block truncate text-[12.5px] text-muted">
                    {formatBytes(f.bytes)} · added {f.added.charAt(0).toLowerCase() + f.added.slice(1)}
                  </span>
                </span>
                <FileBadge label={f.label} />
                <FileMenu file={f} onRename={() => setRenaming(f)} />
              </li>
            );
          })}
        </ul>
      )}

      {shown.length === 0 && <p className="py-3 text-[13px] text-muted">No {label ? FILE_LABEL[label as keyof typeof FILE_LABEL].toLowerCase() : ""} files here.</p>}

      {viewing !== null && images[viewing] && (
        <Lightbox images={images} at={viewing} onMove={setViewing} onClose={() => setViewing(null)} />
      )}
      <RenameDialog file={renaming} onClose={() => setRenaming(null)} />
    </div>
  );
}

function FileMenu({ file, onRename }: { file: FileItem; onRename: () => void }) {
  const toast = useToast();
  const [, start] = useTransition();
  const relabel = (label: string) =>
    start(async () => {
      const r = await setAttachmentLabel(file.id, label);
      toast("error" in r ? { title: r.error, tone: "error" } : { title: "File saved" });
    });
  return (
    <div className="relative z-10 flex shrink-0 items-center">
      <Menu label={`More for ${file.name}`} trigger={<MoreHorizontal size={17} aria-hidden />} triggerClassName="icon-btn hit">
        <MenuItem onSelect={() => void window.open(href(file.id, "?dl=1"), "_self")}>
          <Download size={15} aria-hidden /> Download
        </MenuItem>
        <MenuItem onSelect={onRename}>
          <Pencil size={15} aria-hidden /> Rename
        </MenuItem>
        <MenuSeparator />
        <MenuLabel>Label</MenuLabel>
        {FILE_LABELS.map((l) => (
          <MenuRadioItem key={l} checked={file.label === l} onSelect={() => relabel(l)}>
            {FILE_LABEL[l]}
          </MenuRadioItem>
        ))}
      </Menu>
      <UndoDelete label={`Delete ${file.name}`} what="File" remove={() => deleteAttachment(file.id)} restore={restoreAttachment} />
    </div>
  );
}

function RenameDialog({ file, onClose }: { file: FileItem | null; onClose: () => void }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open={!!file} onClose={onClose} title="Rename file">
      {file && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name") ?? "");
            start(async () => {
              const r = await renameAttachment(file.id, name);
              if ("error" in r) return setError(r.error);
              toast({ title: "File saved" });
              onClose();
            });
          }}
          className="space-y-4"
        >
          <div>
            <label htmlFor="file-name" className="label">Name</label>
            <input id="file-name" name="name" defaultValue={file.name} required maxLength={200} className="input" autoFocus aria-invalid={!!error} aria-describedby={error ? "file-name-error" : undefined} />
            {error && <p id="file-name-error" className="mt-1.5 text-[13px] text-late">{error}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

