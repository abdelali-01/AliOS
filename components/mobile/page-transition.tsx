"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

// The page shown before this one, kept in the browser across template remounts (one per navigation).
let previous: string | null = null;

const depth = (path: string) => path.split("/").filter(Boolean).length;

function direction(from: string | null, to: string) {
  if (!from || from === to) return null;
  const a = depth(from);
  const b = depth(to);
  // /more → /money is opening something from the More list: a push too.
  if (b > a || (from === "/more" && b >= 1)) return "push";
  if (b < a || to === "/more") return "pop";
  return "tab";
}

/**
 * How a page enters on a phone, like a native navigation stack: going deeper
 * (a list to a record) slides in from the right, going back slides in from
 * the left, and switching between sections cross-fades. See .page-enter in
 * globals.css; wider screens keep the gentle rise. Decided in the browser
 * before the first paint, so the server markup never depends on it.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Read from the browser, not usePathname: nothing here may hold up the page's prerender.
    const pathname = window.location.pathname;
    const dir = direction(previous, pathname);
    previous = pathname;
    if (dir) ref.current?.setAttribute("data-dir", dir);
    // Only on mount: the template remounts on every navigation.
  }, []);
  return (
    <div ref={ref} className="page-enter">
      {children}
    </div>
  );
}
