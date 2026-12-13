"use client";

import {
  createContext,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

const ITEMS = "[role=menuitem]:not([disabled]), [role=menuitemradio]:not([disabled]), [role=menuitemcheckbox]:not([disabled])";
const CloseContext = createContext<() => void>(() => {});
const GAP = 6;
const EDGE = 8;
/** Under this width a menu is a sheet along the bottom, in reach of the thumb. */
const SHEET = 640;

/**
 * Places the panel next to its trigger in viewport coordinates. It lives in a
 * portal, so scrolling boards and sidebars can't clip it; it flips to the other
 * side when there isn't room.
 */
function place(trigger: HTMLElement, panel: HTMLElement, side: "top" | "bottom", align: "start" | "end") {
  const r = trigger.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (vw < SHEET) {
    Object.assign(panel.style, {
      left: `${EDGE}px`,
      width: `${vw - EDGE * 2}px`,
      top: "auto",
      bottom: `calc(${EDGE}px + env(safe-area-inset-bottom))`,
      maxHeight: "70dvh",
      visibility: "visible",
    });
    return;
  }
  panel.style.width = "";
  panel.style.bottom = "";
  const h = panel.offsetHeight;
  const w = panel.offsetWidth;
  const below = vh - r.bottom - GAP - EDGE;
  const above = r.top - GAP - EDGE;
  const up = side === "top" ? above >= h || above > below : below < h && above > below;
  const room = up ? above : below;
  const left = align === "end" ? r.right - w : r.left;

  panel.style.maxHeight = `${Math.max(room, 120)}px`;
  panel.style.left = `${Math.min(Math.max(left, EDGE), vw - w - EDGE)}px`;
  panel.style.top = up ? `${Math.max(r.top - GAP - Math.min(h, room), EDGE)}px` : `${r.bottom + GAP}px`;
  panel.style.visibility = "visible";
}

/**
 * A popover menu: opens from its trigger, closes on outside click, Escape or
 * selection, and moves focus with the arrow keys.
 */
export function Menu({
  label,
  trigger,
  triggerClassName = "icon-btn",
  align = "end",
  side = "bottom",
  width = "w-56",
  showTitle = true,
  children,
}: {
  label: string;
  trigger: ReactNode;
  triggerClassName?: string;
  align?: "start" | "end";
  /** "top" opens upward, for triggers pinned to the bottom of the screen. */
  side?: "top" | "bottom";
  width?: string;
  /** Show the label as a native tooltip (off when the trigger already shows it). */
  showTitle?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // A modal dialog makes the rest of the page inert, so a menu inside one renders there.
  const [host, setHost] = useState<HTMLElement | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!root.current?.contains(t) && !panel.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    // Focus the first item.
    requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>(ITEMS)?.focus());
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // Position before paint, and follow the trigger while anything scrolls.
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      if (button.current && panel.current) place(button.current, panel.current, side, align);
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, side, align]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" || (e.key === "Tab" && open)) {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const items = [...(panel.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const nextIndex =
      e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : e.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[nextIndex].focus();
  };

  return (
    <div ref={root} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={showTitle ? label : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(e) => {
          setHost(e.currentTarget.closest("dialog") ?? document.body);
          setOpen((o) => !o);
        }}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {open &&
        host &&
        createPortal(
          // Keyboard events still bubble to the wrapper through the React tree.
          <>
          {/* Dims the page behind the phone sheet; a tap on it closes the menu. */}
          <div aria-hidden className="fixed inset-0 z-50 bg-[rgb(15_14_26/0.35)] sm:hidden" />
          <div
            ref={panel}
            id={id}
            role="menu"
            aria-label={label}
            style={{ visibility: "hidden" }}
            className={`pop fixed top-0 left-0 z-50 overflow-y-auto overscroll-contain p-1.5 ${width}`}
          >
            <CloseContext value={close}>{children}</CloseContext>
          </div>
          </>,
          host,
        )}
    </div>
  );
}

const itemClass =
  "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left max-sm:min-h-12 max-sm:text-[15px] text-[14px] outline-none hover:bg-tint focus-visible:bg-tint disabled:cursor-default disabled:opacity-50";

export function MenuItem({
  onSelect,
  children,
  danger = false,
  disabled = false,
}: {
  onSelect: () => void | Promise<void>;
  children: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}) {
  const close = use(CloseContext);
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled || pending}
      onClick={() =>
        start(async () => {
          await onSelect();
          close();
        })
      }
      className={`${itemClass} ${danger ? "text-late" : "text-ink"}`}
    >
      {children}
    </button>
  );
}

/** One choice of a group; the group is announced by a MenuLabel above it. */
export function MenuRadioItem({
  checked,
  onSelect,
  children,
}: {
  checked: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      onClick={onSelect}
      className={`${itemClass} ${checked ? "font-medium text-primary" : "text-ink"}`}
    >
      {children}
      <span aria-hidden className={`ml-auto size-1.5 rounded-full ${checked ? "bg-primary" : ""}`} />
    </button>
  );
}

/** An on/off setting. Closes the menu once the change is saved. */
export function MenuCheckboxItem({
  checked,
  onSelect,
  children,
}: {
  checked: boolean;
  onSelect: (next: boolean) => void | Promise<void>;
  children: ReactNode;
}) {
  const close = use(CloseContext);
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={checked}
      disabled={pending}
      onClick={() =>
        start(async () => {
          await onSelect(!checked);
          close();
        })
      }
      className={`${itemClass} text-ink`}
    >
      {children}
      <span aria-hidden className={`ml-auto inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors ${checked ? "bg-primary" : "bg-line-strong"}`}>
        <span className={`size-3 rounded-full bg-white transition-transform ${checked ? "translate-x-3" : ""}`} />
      </span>
    </button>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <p className="px-2.5 pt-1.5 pb-1 text-[12px] font-medium text-faint">{children}</p>;
}

export function MenuSeparator() {
  return <hr className="my-1 border-line" />;
}
