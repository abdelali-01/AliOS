"use client";

import { Maximize2 } from "lucide-react";
import { openFocusMode } from "./events";

/** Opens the running session in focus mode. */
export function OpenFocusModeButton({ className = "btn btn-sm" }: { className?: string }) {
  return (
    <button type="button" onClick={openFocusMode} className={className}>
      <Maximize2 size={14} aria-hidden /> Focus mode
    </button>
  );
}
