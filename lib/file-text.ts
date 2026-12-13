import "server-only";
import type { Attachment } from "./db/schema";
import { fetchObject, statObject } from "./storage";
import { MAX_FILE_BYTES, extensionOf } from "./files";

const PLAIN = ["txt", "md", "csv"];
export const READABLE = ["pdf", "docx", ...PLAIN];

const MAX_PDF_PAGES = 500;
const READ_TIMEOUT_MS = 30_000;

export function isReadable(a: Pick<Attachment, "name">) {
  return READABLE.includes(extensionOf(a.name));
}

/** Files come from strangers: gives up on one that takes too long, rather than hold the request open. */
function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("This file took too long to read.")), READ_TIMEOUT_MS);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** The words in a PDF, Word file or text file, for Claude to read. Null for anything else. */
export async function fileText(a: Pick<Attachment, "name" | "key" | "workspaceId" | "location">): Promise<string | null> {
  const ext = extensionOf(a.name);
  if (!READABLE.includes(ext)) return null;
  // A signed upload link stays valid after the save, so the size checked then may not be the size now.
  const stat = await statObject(a);
  if (!stat) throw new Error("This file is missing from storage.");
  if (stat.bytes > MAX_FILE_BYTES) throw new Error("This file is too large to read (over 25 MB).");
  const bytes = await fetchObject(a);
  if (PLAIN.includes(ext)) return new TextDecoder().decode(bytes);
  return withTimeout(ext === "pdf" ? pdfText(bytes) : docxText(bytes));
}

async function pdfText(bytes: Uint8Array) {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes);
  if (pdf.numPages > MAX_PDF_PAGES) throw new Error(`This PDF is too long to read (over ${MAX_PDF_PAGES} pages).`);
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

async function docxText(bytes: Uint8Array) {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  return value;
}
