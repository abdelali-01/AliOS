"use client";

import { Search } from "lucide-react";
import { openPalette } from "../command-palette";

/** Opens the command palette (search and create) from a server page, e.g. not-found. */
export function OpenSearchButton({ label }: { label: string }) {
  return (
    <button type="button" onClick={() => openPalette()} className="btn">
      <Search size={15} aria-hidden /> {label}
    </button>
  );
}
