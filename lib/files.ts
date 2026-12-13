/** Uploaded files: what's accepted and how they're labelled. Shared by the server and the upload dialog. */

export const FILE_LABELS = ["spec", "brief", "contract", "design", "asset", "other"] as const;
export type FileLabel = (typeof FILE_LABELS)[number];

export const FILE_LABEL: Record<FileLabel, string> = {
  spec: "Spec",
  brief: "Brief",
  contract: "Contract",
  design: "Design",
  asset: "Asset",
  other: "Other",
};

export function isFileLabel(v: unknown): v is FileLabel {
  return typeof v === "string" && (FILE_LABELS as readonly string[]).includes(v);
}

/** Big enough for any spec or design export; a phone video belongs elsewhere. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif", "svg", "heic"] as const;
export const DOCUMENT_EXTENSIONS = ["pdf", "doc", "docx", "xls", "xlsx", "csv", "ppt", "pptx", "txt", "md", "zip"] as const;
export const FILE_EXTENSIONS: readonly string[] = [...DOCUMENT_EXTENSIONS, ...IMAGE_EXTENSIONS];

/** For the file input's `accept`. */
export const FILE_ACCEPT = FILE_EXTENSIONS.map((e) => `.${e}`).join(",");

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function isImageName(name: string) {
  return (IMAGE_EXTENSIONS as readonly string[]).includes(extensionOf(name));
}

/** Images a browser can draw: these get a thumbnail and open in the preview. HEIC can't, so it's a plain file. */
export const DRAWABLE_EXTENSIONS: readonly string[] = ["jpg", "jpeg", "png", "webp", "gif", "svg"];

export function isDrawable(name: string) {
  return DRAWABLE_EXTENSIONS.includes(extensionOf(name));
}

/** Why a file can't be uploaded, or null when it can. */
const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  heic: "image/heic",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
};

/** From the file's extension, never the browser's word. */
export function contentTypeFor(name: string) {
  return CONTENT_TYPES[extensionOf(name)] ?? "application/octet-stream";
}

/** Types a browser can only display. An SVG can run scripts, so it's saved instead of opened. */
const OPENS_IN_BROWSER = ["pdf", "jpg", "jpeg", "png", "webp", "gif", "txt"];

export function opensInBrowser(name: string) {
  return OPENS_IN_BROWSER.includes(extensionOf(name));
}

export function fileProblem(name: string, bytes: number): string | null {
  if (!FILE_EXTENSIONS.includes(extensionOf(name))) return "This type of file can't be uploaded.";
  if (bytes > MAX_FILE_BYTES) return "Larger than 25 MB.";
  if (bytes === 0) return "This file is empty.";
  return null;
}

/** "840 KB", "2.4 MB", "1 GB", "1.5 GB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  const gb = bytes / 1024 ** 3;
  return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
}

/** What the file is, for its icon. */
export type FileKind = "image" | "pdf" | "sheet" | "slides" | "archive" | "text";

export function fileKind(name: string): FileKind {
  const ext = extensionOf(name);
  if ((IMAGE_EXTENSIONS as readonly string[]).includes(ext)) return "image";
  if (ext === "pdf") return "pdf";
  if (["xls", "xlsx", "csv"].includes(ext)) return "sheet";
  if (["ppt", "pptx"].includes(ext)) return "slides";
  if (ext === "zip") return "archive";
  return "text";
}

/** Where a file was uploaded: one lead, project, client, content piece or lead magnet. */
export type FileTarget = { kind: "deal" | "project" | "client" | "content" | "resource"; id: string };
