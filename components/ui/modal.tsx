"use client";

import { createContext, useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { X } from "lucide-react";

/** Set by ModalButton: a form inside it closes the modal once it saves. */
export const CloseModalContext = createContext<(() => void) | null>(null);

/**
 * A button that opens its form in a modal and closes it after a successful
 * save. The children can be server-rendered forms.
 */
export function ModalButton({
  trigger,
  className = "btn",
  title,
  description,
  size,
  children,
}: {
  trigger: ReactNode;
  className?: string;
  title: ReactNode;
  description?: ReactNode;
  size?: "md" | "lg";
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {trigger}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} description={description} size={size}>
        <CloseModalContext value={() => setOpen(false)}>{children}</CloseModalContext>
      </Modal>
    </>
  );
}

/**
 * A modal dialog for forms that would otherwise expand in place. Closes on
 * Escape, the close button, or a click on the backdrop. Its body scrolls on
 * its own, never the page behind it.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  size = "md",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  size?: "md" | "lg";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const drag = useSheetDrag(ref, onClose);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={`dialog overflow-hidden ${size === "lg" ? "sm:!max-w-[min(640px,calc(100vw-32px))]" : "sm:!max-w-[min(480px,calc(100vw-32px))]"}`}
    >
      {open && (
        <div className="flex max-h-[min(calc(100dvh-2rem-8px),760px)] flex-col max-sm:max-h-[86dvh]">
          {/* On phones the grab bar and header drag the sheet down to close it. */}
          <div {...drag} className="shrink-0 max-sm:touch-none">
          <div aria-hidden className="mx-auto mt-2 h-1 w-9 rounded-full bg-line-strong sm:hidden" />
          <header className="flex items-start gap-3 border-b border-line px-5 pt-4 pb-3 max-sm:pt-3">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="heading text-pretty">{title}</h2>
              {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="icon-btn -mr-2 -mt-1">
              <X size={18} aria-hidden />
            </button>
          </header>
          </div>
          <div className="overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        </div>
      )}
    </dialog>
  );
}

/** Beyond this (px), or flicked faster than FLICK (px/ms), letting go closes the sheet. */
const DISMISS = 110;
const FLICK = 0.6;

/**
 * Phones: the sheet's header (with its grab bar) drags the sheet down, and
 * letting go far or fast enough closes it; otherwise it springs back. Wider
 * screens show a centred dialog and ignore it.
 */
function useSheetDrag(ref: React.RefObject<HTMLDialogElement | null>, onClose: () => void) {
  const start = useRef<{ y: number; t: number; id: number } | null>(null);
  const last = useRef({ y: 0, t: 0 });

  const phone = () => typeof window !== "undefined" && window.matchMedia("(max-width: 639.98px)").matches;
  const set = (y: number, animate: boolean) => {
    const d = ref.current;
    if (!d) return;
    d.style.transition = animate ? "transform 220ms cubic-bezier(0.2, 0, 0, 1)" : "none";
    d.style.transform = y ? `translateY(${y}px)` : "";
  };

  return {
    onPointerDown(e: ReactPointerEvent<HTMLElement>) {
      if (!phone() || (e.target as HTMLElement).closest("button, a, input, select, textarea")) return;
      start.current = { y: e.clientY, t: e.timeStamp, id: e.pointerId };
      last.current = { y: e.clientY, t: e.timeStamp };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>) {
      const s = start.current;
      if (!s || s.id !== e.pointerId) return;
      const dy = e.clientY - s.y;
      // Up is resisted: the sheet is already as tall as it gets.
      set(dy > 0 ? dy : dy / 6, false);
      last.current = { y: e.clientY, t: e.timeStamp };
    },
    onPointerUp(e: ReactPointerEvent<HTMLElement>) {
      const s = start.current;
      start.current = null;
      if (!s) return;
      const dy = e.clientY - s.y;
      const dt = Math.max(1, e.timeStamp - last.current.t);
      const speed = (e.clientY - last.current.y) / dt;
      if (dy > DISMISS || (dy > 24 && speed > FLICK)) {
        const d = ref.current;
        set(d ? d.getBoundingClientRect().height : 600, true);
        window.setTimeout(() => {
          onClose();
          set(0, false);
        }, 200);
      } else {
        set(0, true);
      }
    },
    onPointerCancel() {
      start.current = null;
      set(0, true);
    },
  };
}
