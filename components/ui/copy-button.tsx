"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useToast } from "./toaster";

/** Copies a value, with a moment of "Copied" feedback. */
export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          toast({ title: "Your browser blocked the clipboard. Select the text and copy it.", tone: "error" });
        }
      }}
      className="btn btn-ghost btn-sm shrink-0"
    >
      {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </button>
  );
}
