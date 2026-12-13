"use client";

import { createContext, use, useCallback, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Modal } from "../ui/modal";

/** What `?open=` can name: a modal, or the unplanned-tasks panel. */
export const PLAN_PANELS = ["task", "review", "decisions", "goals", "unplanned"] as const;
export type PlanPanel = (typeof PLAN_PANELS)[number];

type Ctx = { open: PlanPanel | null; setOpen: (panel: PlanPanel | null) => void };
const PlanUIContext = createContext<Ctx>({ open: null, setOpen: () => {} });

export function usePlanUI() {
  return use(PlanUIContext);
}

/**
 * Which Plan modal or panel is open, kept in the URL (`?open=review`) so it
 * survives a reload and can be linked to from the palette.
 */
export function PlanUIProvider({ children }: { children: ReactNode }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const fromUrl = params.get("open");
  const open = PLAN_PANELS.includes(fromUrl as PlanPanel) ? (fromUrl as PlanPanel) : null;

  // The native history API updates useSearchParams without a server round trip.
  const setOpen = useCallback(
    (panel: PlanPanel | null) => {
      const next = new URLSearchParams(params.toString());
      if (panel) next.set("open", panel);
      else next.delete("open");
      const qs = next.toString();
      window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
    },
    [params, pathname],
  );

  return <PlanUIContext value={{ open, setOpen }}>{children}</PlanUIContext>;
}

/** A modal opened by `?open=<id>`. */
export function PlanModal({
  id,
  title,
  description,
  size,
  children,
}: {
  id: PlanPanel;
  title: ReactNode;
  description?: ReactNode;
  size?: "md" | "lg";
  children: ReactNode;
}) {
  const { open, setOpen } = usePlanUI();
  return (
    <Modal open={open === id} onClose={() => open === id && setOpen(null)} title={title} description={description} size={size}>
      {children}
    </Modal>
  );
}

/** A button that opens a Plan modal or panel. */
export function OpenPanelButton({
  panel,
  className = "btn btn-sm",
  label,
  children,
}: {
  panel: PlanPanel;
  className?: string;
  /** Accessible name when the content is short or icon-only. */
  label?: string;
  children: ReactNode;
}) {
  const { open, setOpen } = usePlanUI();
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={panel === "unplanned" ? open === panel : undefined}
      aria-haspopup={panel === "unplanned" ? undefined : "dialog"}
      onClick={() => setOpen(open === panel ? null : panel)}
      className={className}
    >
      {children}
    </button>
  );
}

/** Closes the open modal; for forms that finish inside one. */
export function useClosePanel() {
  const { setOpen } = usePlanUI();
  return () => setOpen(null);
}
