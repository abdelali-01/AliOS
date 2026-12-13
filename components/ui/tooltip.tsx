"use client";

import { useEffect, useState, type RefObject } from "react";

type Tip = { text: string; top: number; left: number };

/**
 * Labels for the icon-only sidebar rail. Any element inside `root` with a
 * `data-tip` shows it on hover or keyboard focus while the rail is collapsed.
 * The tip is fixed-positioned so the scrolling nav can't clip it. Each item
 * already carries its label as text, so the tip itself is hidden from
 * assistive tech.
 */
export function RailTooltips({ root }: { root: RefObject<HTMLElement | null> }) {
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const show = (e: Event) => {
      const target = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null;
      if (!target || document.documentElement.getAttribute("data-sidebar") !== "rail") return setTip(null);
      if (e.type === "focusin" && !target.matches(":focus-visible")) return;
      const r = target.getBoundingClientRect();
      setTip({ text: target.dataset.tip ?? "", top: r.top + r.height / 2, left: r.right + 10 });
    };
    const hide = () => setTip(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    el.addEventListener("pointerover", show);
    el.addEventListener("focusin", show);
    el.addEventListener("pointerleave", hide);
    el.addEventListener("focusout", hide);
    el.addEventListener("click", hide);
    el.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("pointerover", show);
      el.removeEventListener("focusin", show);
      el.removeEventListener("pointerleave", hide);
      el.removeEventListener("focusout", hide);
      el.removeEventListener("click", hide);
      el.removeEventListener("scroll", hide, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [root]);

  if (!tip) return null;
  return (
    <div aria-hidden className="rail-tip" style={{ top: tip.top, left: tip.left }}>
      {tip.text}
    </div>
  );
}
