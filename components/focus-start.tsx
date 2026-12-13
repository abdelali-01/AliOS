"use client";

import { Play } from "lucide-react";
import { openPalette } from "./command-palette";

/** Opens the palette's timer with a focus block selected. */
export function StartFocusButton({ className = "btn btn-primary" }: { className?: string }) {
  return (
    <button type="button" onClick={() => openPalette("focus")} className={className}>
      <Play size={15} aria-hidden /> Start focus
    </button>
  );
}
