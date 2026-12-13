"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * The page's large title: the h1 of the page on screen. Next keeps pages you
 * left in the DOM, hidden (React Activity), so the visible one is the current page.
 */
function currentH1() {
  return [...document.querySelectorAll<HTMLElement>("main h1")].find((h) => h.checkVisibility()) ?? null;
}

/**
 * The iOS large title: the page's own h1 is the big title, and once it scrolls
 * under the top bar its text fades in, small, in the bar. While it shows, the
 * back link shrinks to its chevron (as on iOS), and the title only takes the
 * room between that and the bar's icons, so the two never overlap. Phones only.
 */
export function BarTitle() {
  const pathname = usePathname();
  const ref = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<{ path: string; title: string | null; shown: boolean } | null>(null);
  const title = state?.path === pathname ? state.title : null;
  const shown = !!title && state?.path === pathname && state.shown;

  useEffect(() => {
    let io: IntersectionObserver | null = null;
    let watched: HTMLElement | null = null;
    let tries = 0;
    let timer = 0;
    const watch = () => {
      const h1 = currentH1();
      // Still the old page, or not streamed in yet: look again shortly.
      if (!h1 || h1 === watched) {
        if (tries++ < 60) timer = window.setTimeout(watch, 150);
        return;
      }
      io?.disconnect();
      watched = h1;
      const bar = document.querySelector("header")?.getBoundingClientRect().height ?? 56;
      io = new IntersectionObserver(
        ([e]) => setState({ path: pathname, title: h1.dataset.shortTitle || h1.textContent?.trim() || null, shown: !e.isIntersecting }),
        { rootMargin: `-${Math.round(bar)}px 0px 0px 0px` },
      );
      io.observe(h1);
      // The page that was leaving may have been the first found: keep checking until the new one settles.
      if (tries++ < 60) timer = window.setTimeout(watch, 300);
    };
    timer = window.setTimeout(watch, 0);
    return () => {
      window.clearTimeout(timer);
      io?.disconnect();
    };
  }, [pathname]);

  // While shown: the back link drops its label, and the title fits the space left by the icons.
  useEffect(() => {
    const root = document.documentElement;
    if (shown) root.setAttribute("data-bar-title", "");
    else root.removeAttribute("data-bar-title");
    const el = ref.current;
    const header = el?.closest("header");
    if (shown && el && header) {
      const box = header.getBoundingClientRect();
      const icons = [...header.querySelectorAll<HTMLElement>(":scope > button, :scope > a, :scope > div, :scope > span:not([data-bar-title])")].filter(
        (n) => n.offsetParent !== null && n.getBoundingClientRect().width > 0,
      );
      const firstIcon = Math.min(box.right, ...icons.map((n) => n.getBoundingClientRect().left));
      const back = header.querySelector("nav a[href]");
      const left = back && (back as HTMLElement).offsetParent ? 44 : 16;
      const right = Math.max(16, box.right - firstIcon + 8);
      // Centred when there's room for it, otherwise between the chevron and the icons.
      const side = Math.max(left, right);
      const centred = box.width - side * 2 > 120;
      el.style.left = `${centred ? side : left}px`;
      el.style.right = `${centred ? side : right}px`;
    }
    return () => root.removeAttribute("data-bar-title");
  }, [shown, pathname]);

  return (
    <span
      ref={ref}
      aria-hidden
      data-bar-title
      className={`pointer-events-none absolute bottom-0 flex h-14 items-center justify-center text-[17px] font-semibold transition-[opacity,translate] duration-200 md:hidden ${
        shown ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"
      }`}
    >
      <span className="truncate">{title}</span>
    </span>
  );
}
