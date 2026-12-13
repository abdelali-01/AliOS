"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Ellipsis } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { usePhone } from "./use-phone";

/** The slot in the top bar where a page's ⋯ button goes (components/top-bar.tsx). */
export const TOPBAR_MORE_ID = "topbar-more";

/**
 * A page's header actions. On wider screens they sit in the header as they
 * always did. On phones they move into an action sheet opened by ⋯ in the
 * top bar, each button a full-width row (see .action-sheet-items).
 *
 * The children stay mounted the whole time (only moved), so a button that
 * opens its own dialog (delete, edit) keeps working from the sheet.
 */
export function PhoneActions({ children, title }: { children: ReactNode; title?: string }) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  // Only read in the browser: `phone` is false on the server and during hydration.
  const slot = phone ? document.getElementById(TOPBAR_MORE_ID) : null;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  if (!phone) return <div className="flex flex-wrap items-center gap-2">{children}</div>;

  return (
    <>
      {slot &&
        createPortal(
          <button
            type="button"
            aria-label="More actions"
            aria-haspopup="dialog"
            onClick={() => {
              haptic();
              setOpen(true);
            }}
            className="icon-btn"
          >
            <Ellipsis size={22} aria-hidden />
          </button>,
          slot,
        )}
      <dialog
        ref={ref}
        aria-label={title ?? "Actions"}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === ref.current) {
            setOpen(false);
            return;
          }
          // A tap on an action closes the sheet, unless it opened a dialog of its own (that one stacks on top).
          if ((e.target as HTMLElement).closest("button, a")) {
            window.setTimeout(() => {
              if (document.querySelectorAll("dialog[open]").length <= 1) setOpen(false);
            }, 50);
          }
        }}
        className="dialog action-sheet bg-transparent! border-0! shadow-none!"
      >
        <div className="flex flex-col gap-2 px-2 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <div className="action-sheet-items">{children}</div>
          <button type="button" onClick={() => setOpen(false)} className="min-h-14 w-full rounded-[14px] bg-surface text-[17px] font-semibold text-primary active:bg-sunken">
            Cancel
          </button>
        </div>
      </dialog>
    </>
  );
}
