"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { staticTrail, type Crumb } from "@/lib/crumbs-shared";
import { TAB_ROOTS } from "@/lib/nav";

export type { Crumb };

// Titles already looked up this session, so going back and forth is instant.
// They're shown at once and checked again in the background.
const known = new Map<string, Crumb[]>();

const CRUMBS_EVENT = "alios:crumbs";

/** The phone's tab roots (components/mobile-tabs.tsx): no back link there. */
const PHONE_TABS: readonly string[] = TAB_ROOTS;

/** Reads the trail again after the page changed it, e.g. a renamed record. */
export function refreshCrumbs() {
  known.clear();
  window.dispatchEvent(new Event(CRUMBS_EVENT));
}

/** The top bar trail for the current page. Below `sm` a subpage shows only a back link to its parent. */
export function PageCrumbs() {
  const pathname = usePathname();
  const base = staticTrail(pathname);
  const [looked, setLooked] = useState<{ path: string; trail: Crumb[] } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const on = () => setVersion((v) => v + 1);
    window.addEventListener(CRUMBS_EVENT, on);
    return () => window.removeEventListener(CRUMBS_EVENT, on);
  }, []);

  useEffect(() => {
    if (!base.needsLookup) return;
    const controller = new AbortController();
    fetch(`/api/crumbs?path=${encodeURIComponent(pathname)}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { trail: Crumb[] } | null) => {
        if (!data) return;
        known.set(pathname, data.trail);
        setLooked({ path: pathname, trail: data.trail });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [pathname, base.needsLookup, version]);

  const trail = (looked?.path === pathname ? looked.trail : known.get(pathname)) ?? base.trail;
  return <Breadcrumbs trail={trail} loading={base.needsLookup && trail === base.trail} />;
}

export function Breadcrumbs({ trail, loading = false }: { trail: Crumb[]; loading?: boolean }) {
  const last = trail.length - 1;
  // Phones show one crumb: the parent as a back link ("‹ Pipeline"). A top-level page shows none:
  // its large title is on the page, and shrinks into the bar on scroll (components/mobile/bar-title.tsx).
  const parent = (() => {
    for (let i = loading ? last : last - 1; i >= 0; i--) if (trail[i].phone !== false) return i;
    return -1;
  })();
  const phoneShows = (i: number) => parent >= 0 && i === parent;
  // Phones: a section that isn't a tab (Money, Pipeline…) is opened from More, so it goes back there.
  // The admin console has no tabs: its pages open from the menu.
  const fromMore = !loading && trail.length === 1 && !PHONE_TABS.includes(trail[0].href) && !trail[0].href.startsWith("/admin");
  return (
    <ol className="flex min-w-0 items-center gap-1 text-[14px]">
      {fromMore && (
        <li className="md:hidden">
          <Link href="/more" className="-ml-1.5 flex items-center py-2.5 pr-2 text-[17px] text-primary active:opacity-50">
            <ChevronLeft size={26} strokeWidth={2.25} aria-hidden className="-ml-1 shrink-0" />
            <span className="bar-back-label">More</span>
          </Link>
        </li>
      )}
      {trail.map((c, i) => (
        <li
          // Two crumbs can share an href (a settings hub links to its first tab): a duplicate key
          // left stale <li>s behind on every render, piling up "‹ Workspace ‹ Workspace…" on phones.
          key={`${i}:${c.href}`}
          className={`flex min-w-0 items-center gap-1 ${phoneShows(i) ? "" : "max-md:hidden"} ${i < last ? "shrink-0" : ""}`}
        >
          {i > 0 && <ChevronRight size={14} aria-hidden className="shrink-0 text-faint max-md:hidden" />}
          <Link
            href={c.href}
            title={c.label}
            aria-current={i === last && !loading ? "page" : undefined}
            className={`flex min-w-0 items-center rounded-md px-1.5 py-1 transition-colors ${
              i === last && !loading
                ? "font-semibold text-ink"
                : "max-w-[14rem] text-muted hover:bg-tint hover:text-primary max-md:-ml-1.5 max-md:max-w-[10rem] max-md:py-2.5 max-md:pr-2 max-md:text-[17px] max-md:font-normal max-md:text-primary max-md:hover:bg-transparent max-md:active:opacity-50"
            }`}
          >
            {/* Phones: "‹ Parent" is one link, the arrow included. */}
            {i === parent && <ChevronLeft size={26} strokeWidth={2.25} aria-hidden className="-ml-1 shrink-0 text-primary md:hidden" />}
            <span className={`truncate ${i === parent ? "bar-back-label" : ""}`}>{c.label}</span>
          </Link>
        </li>
      ))}
      {loading && (
        <li aria-hidden className="flex items-center gap-1 max-md:hidden">
          <ChevronRight size={14} className="shrink-0 text-faint" />
          <span className="block h-4 w-32 animate-pulse rounded bg-tint" />
        </li>
      )}
    </ol>
  );
}

export function BreadcrumbsSkeleton() {
  return <span aria-hidden className="block h-4 w-40 animate-pulse rounded bg-tint" />;
}
