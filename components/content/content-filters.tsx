"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { CTA_TYPES, FORMATS, PLATFORMS } from "@/lib/content";

const KEYS = ["q", "pillar", "format", "platform", "cta", "series", "rejected"] as const;

/**
 * Search and filters for the studio, kept in the URL so a filtered board can
 * be reloaded or shared. Each active filter also shows as a chip that clears it.
 */
export function ContentFilters({
  pillars,
  series,
  rejected = false,
}: {
  pillars: string[];
  series: string[];
  /** Offer the Rejected filter ("Show pipeline data" is on). */
  rejected?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [pending, start] = useTransition();

  const set = (key: (typeof KEYS)[number], value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    start(() => router.replace(`${pathname}?${next}`, { scroll: false }));
  };

  // Typing searches after a short pause, not on every key.
  useEffect(() => {
    if ((params.get("q") ?? "") === q) return;
    const t = setTimeout(() => set("q", q.trim()), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const select = (key: (typeof KEYS)[number], label: string, options: readonly (readonly [string, string])[]) => (
    <select
      aria-label={label}
      value={params.get(key) ?? ""}
      onChange={(e) => set(key, e.target.value)}
      className={`input w-auto min-w-0 shrink-0 py-1.5 text-[13.5px] ${params.get(key) ? "border-primary font-medium text-primary" : ""}`}
    >
      <option value="">{label}</option>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );

  const active = KEYS.filter((k) => params.get(k));
  const labelOf = (k: (typeof KEYS)[number], v: string) =>
    k === "rejected" ? "Rejected" : k === "cta" ? (v === "none" ? "No CTA" : CTA_TYPES.find((t) => t.value === v)?.label ?? v) : k === "pillar" && v === "none" ? "No pillar" : k === "q" ? `“${v}”` : k === "series" ? `#${v}` : v;

  return (
    <div className="mb-5 space-y-2" aria-busy={pending}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 basis-60">
          <Search size={15} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search titles, hooks, scripts, keywords"
            aria-label="Search content"
            className="input pl-9"
          />
        </div>
        <div className="flex max-w-full gap-2 overflow-x-auto [scrollbar-width:none]">
          {select("pillar", "Pillar", [...pillars.map((p) => [p, p] as const), ["none", "No pillar"]])}
          {select("format", "Format", FORMATS.map((f) => [f, f] as const))}
          {select("platform", "Platform", PLATFORMS.map((p) => [p, p] as const))}
          {select("cta", "CTA", [...CTA_TYPES.map((t) => [t.value, t.label] as const), ["none", "No CTA"]])}
          {series.length > 0 && select("series", "Series", series.map((s) => [s, s] as const))}
          {rejected && (
            <button
              type="button"
              aria-pressed={params.get("rejected") === "1"}
              onClick={() => set("rejected", params.get("rejected") === "1" ? "" : "1")}
              className={`input w-auto shrink-0 py-1.5 text-[13.5px] ${params.get("rejected") === "1" ? "border-primary font-medium text-primary" : ""}`}
            >
              Rejected
            </button>
          )}
        </div>
      </div>
      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {active.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                if (k === "q") setQ("");
                set(k, "");
              }}
              className="inline-flex min-h-8 items-center gap-1 rounded-full bg-tint px-2.5 text-[12.5px] font-medium pointer-coarse:min-h-10"
              aria-label={`Clear ${k === "q" ? "search" : k}`}
            >
              {labelOf(k, params.get(k)!)} <X size={12} aria-hidden />
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setQ("");
              const next = new URLSearchParams(params);
              KEYS.forEach((k) => next.delete(k));
              start(() => router.replace(`${pathname}?${next}`, { scroll: false }));
            }}
            className="link text-[12.5px]"
          >
            Clear all
          </button>
        </div>
      )}
    </div>
  );
}
