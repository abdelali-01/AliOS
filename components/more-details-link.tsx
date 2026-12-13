"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";

const CARRIED = ["title", "contactName", "company", "source", "track"];

/** Opens the full lead form, carrying over what was typed in the quick-add bar. */
export function MoreDetailsLink({ className }: { className?: string }) {
  const router = useRouter();
  return (
    <Link
      href="/leads/new"
      className={className}
      onClick={(e) => {
        const form = e.currentTarget.closest("form");
        if (!form || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        const data = new FormData(form);
        const params = new URLSearchParams();
        for (const key of CARRIED) {
          const value = String(data.get(key) ?? "").trim();
          if (value) params.set(key, value);
        }
        if (!params.size) return;
        e.preventDefault();
        router.push(`/leads/new?${params}`);
      }}
    >
      More details <ChevronRight size={15} aria-hidden className="-mr-1" />
    </Link>
  );
}
