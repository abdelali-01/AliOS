"use client";

import { useCallback, useRef, useState } from "react";
import { prepareUpload, saveAttachment } from "@/app/actions/attachments";
import { fileProblem, isDrawable, isImageName, type FileLabel, type FileTarget } from "@/lib/files";
import { useToast } from "../ui/toaster";

export type Upload = {
  key: string;
  file: File;
  /** 0 to 1 while it uploads. */
  progress: number;
  state: "queued" | "uploading" | "done" | "failed";
  error: string | null;
  /** The plan's storage is full (P5.9): offer the plans instead of a retry. */
  upgrade?: boolean;
  /** False when the file itself is refused (type, size): trying again won't help. */
  retryable: boolean;
};

/** A first guess from the name: "cahier des charges.pdf" is a spec, a picture is an asset. Changeable afterwards. */
function guessLabel(name: string): FileLabel {
  if (isImageName(name)) return "asset";
  const n = name.toLowerCase();
  if (/cahier|spec|requirement|exigence/.test(n)) return "spec";
  if (/brief/.test(n)) return "brief";
  if (/contrat|contract|devis|signed|sign[ée]/.test(n)) return "contract";
  if (/maquette|design|figma|mockup|wireframe|charte/.test(n)) return "design";
  return "other";
}

/** Pasted screenshots arrive as "image.png"; give them a name worth keeping. */
function named(file: File) {
  if (file.name && file.name !== "image.png") return file;
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "-");
  return new File([file], `Screenshot ${stamp}.png`, { type: file.type });
}

/** PUTs a file to a signed R2 link, reporting progress from 0 to 1. */
function put(url: string, body: Blob, contentType: string, onProgress?: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    if (onProgress) xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("Storage refused the file. Try again.")));
    // A blocked request (often the bucket's CORS rules) lands here too.
    xhr.onerror = () => reject(new Error("The upload couldn't reach storage. Try again."));
    xhr.send(body);
  });
}

/** A small WebP of an image, drawn in the browser so the tiles don't load full photos. */
async function thumbnail(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const width = img.naturalWidth || 480;
    const height = img.naturalHeight || 360;
    const scale = Math.min(1, 640 / width, 480 / height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/webp", 0.8));
    if (!blob) throw new Error("No thumbnail");
    return { blob, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

let nextKey = 1;
/** How long a finished upload stays in the queue with its check mark. */
const DONE_MS = 1600;

/**
 * Uploads start the moment files are added: straight to the R2 bucket, three
 * at a time, each with its own progress. Refused and failed ones stay listed
 * with the reason until retried or dismissed.
 */
export function useUploads(target: FileTarget) {
  const toast = useToast();
  const [items, setItems] = useState<Upload[]>([]);
  const files = useRef(new Map<string, File>());

  const patch = useCallback((key: string, p: Partial<Upload>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i))), []);

  const send = useCallback(
    async (key: string, file: File) => {
      patch(key, { state: "uploading", progress: 0, error: null, retryable: true });
      try {
        const shot = isDrawable(file.name) ? await thumbnail(file).catch(() => null) : null;
        const slot = await prepareUpload(target, { name: file.name, bytes: file.size, type: file.type, thumb: !!shot });
        if ("error" in slot) throw Object.assign(new Error(slot.error), { upgrade: Boolean(slot.upgrade) });
        await put(slot.url, file, slot.contentType, (p) => patch(key, { progress: p }));
        // The thumbnail is a nicety: if it fails, the tile shows the original.
        if (shot && slot.thumbUrl) await put(slot.thumbUrl, shot.blob, "image/webp").catch(() => {});
        const saved = await saveAttachment(target, {
          key: slot.key,
          thumbKey: slot.thumbKey,
          name: file.name,
          label: guessLabel(file.name),
          width: shot?.width,
          height: shot?.height,
        });
        if ("error" in saved) throw Object.assign(new Error(saved.error), { upgrade: Boolean(saved.upgrade) });
        patch(key, { state: "done", progress: 1 });
        setTimeout(() => {
          files.current.delete(key);
          setItems((list) => list.filter((i) => i.key !== key));
        }, DONE_MS);
        return true;
      } catch (err) {
        const upgrade = Boolean((err as { upgrade?: boolean }).upgrade);
        patch(key, { state: "failed", error: err instanceof Error ? err.message : "The upload failed.", upgrade, ...(upgrade ? { retryable: false } : {}) });
        return false;
      }
    },
    [patch, target],
  );

  /** Sends a batch three at a time, then says how many made it. */
  const run = useCallback(
    async (keys: string[]) => {
      const queue = [...keys];
      let done = 0;
      await Promise.all(
        Array.from({ length: Math.min(3, queue.length) }, async () => {
          for (let key = queue.shift(); key; key = queue.shift()) {
            const file = files.current.get(key);
            if (file && (await send(key, file))) done++;
          }
        }),
      );
      if (done) toast({ title: done === 1 ? "File added" : `${done} files added` });
    },
    [send, toast],
  );

  const add = useCallback(
    (picked: FileList | File[]) => {
      const fresh: Upload[] = [...picked].map(named).map((file) => {
        const key = String(nextKey++);
        files.current.set(key, file);
        const problem = fileProblem(file.name, file.size);
        return { key, file, progress: 0, state: problem ? "failed" : "queued", error: problem, retryable: !problem };
      });
      if (!fresh.length) return;
      setItems((list) => [...list, ...fresh]);
      void run(fresh.filter((i) => i.state === "queued").map((i) => i.key));
    },
    [run],
  );

  const retry = useCallback((key: string) => void run([key]), [run]);
  const dismiss = useCallback((key: string) => {
    files.current.delete(key);
    setItems((list) => list.filter((i) => i.key !== key));
  }, []);

  return { items, add, retry, dismiss, busy: items.some((i) => i.state === "queued" || i.state === "uploading") };
}
