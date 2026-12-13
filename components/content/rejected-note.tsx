"use client";

import { useTransition } from "react";
import { ThumbsDown } from "lucide-react";
import { setContentStatus } from "@/app/actions/content";
import { formatDay } from "@/lib/dates";
import { useToast } from "../ui/toaster";

/** A rejected piece: when and why, and the way back to the board. */
export function RejectedNote({ id, title, reason, on, compact = false }: { id: string; title: string; reason: string | null; on: string | null; compact?: boolean }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const back = () =>
    start(async () => {
      await setContentStatus(id, "idea");
      toast({ title: `“${title}” is back in Ideas` });
    });
  if (compact) {
    return (
      <button type="button" onClick={back} disabled={pending} className="btn btn-sm relative z-10">
        {pending ? "Moving…" : "Back to idea"}
      </button>
    );
  }
  return (
    <div role="status" className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-late-soft px-4 py-3 text-[14px]">
      <ThumbsDown size={16} aria-hidden className="text-late" />
      <p className="min-w-0 flex-1">
        <span className="font-semibold">Rejected{on ? ` on ${formatDay(on)}` : ""}</span>
        {reason ? <span dir="auto">: {reason}</span> : "."}
      </p>
      <button type="button" onClick={back} disabled={pending} className="btn btn-sm">
        {pending ? "Moving…" : "Back to idea"}
      </button>
    </div>
  );
}
