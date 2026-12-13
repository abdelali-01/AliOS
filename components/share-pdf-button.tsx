"use client";

import { useState, useSyncExternalStore } from "react";
import { Share2 } from "lucide-react";

const noSubscribe = () => () => {};
// Unknown on the server; phones that can share files (Android Chrome) show the button.
const canShareFiles = () => typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([""], "x.pdf", { type: "application/pdf" })] });

/** Hands the PDF itself to the phone's share sheet: WhatsApp, Gmail, Drive… */
export function SharePdfButton({ src, filename, title, className = "btn" }: { src: string; filename: string; title: string; className?: string }) {
  const supported = useSyncExternalStore(noSubscribe, canShareFiles, () => false);
  const [pending, setPending] = useState(false);
  if (!supported) return null;

  async function share() {
    setPending(true);
    try {
      const res = await fetch(src);
      if (!res.ok) throw new Error();
      const safe = filename.replace(/\.pdf$/i, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
      const file = new File([await res.blob()], `${safe || "document"}.pdf`, { type: "application/pdf" });
      await navigator.share({ files: [file], title });
    } catch (err) {
      // Closing the share sheet is not an error; anything else falls back to a plain download.
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        const link = document.createElement("a");
        link.href = `${src}?download=1`;
        link.click();
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <button type="button" onClick={share} disabled={pending} className={className}>
      <Share2 size={16} aria-hidden /> {pending ? "Preparing…" : "Share"}
    </button>
  );
}
