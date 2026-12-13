"use client";

import type { ReactNode } from "react";
import { openPalette, type PaletteStart } from "./command-palette";

/** A button that opens the command palette straight on one create flow (a lead, a task, an idea, focus). */
export function PaletteButton({ start, className = "btn btn-sm", children }: { start: PaletteStart; className?: string; children: ReactNode }) {
  return (
    <button type="button" className={className} onClick={() => openPalette(start)}>
      {children}
    </button>
  );
}
