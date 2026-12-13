"use client";

import { useRef, useState, useTransition } from "react";
import { addTask } from "@/app/actions/tasks";

/**
 * Get a stray thought out of your head without leaving the session: it is
 * saved as a task in Unplanned, to deal with later.
 */
export function ParkThought({ onParked, onClose }: { onParked: (title: string) => void; onClose: () => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);

  return (
    <form
      className="w-[min(380px,calc(100vw-2rem))] rounded-2xl border border-white/10 bg-[#15132a]/95 p-4 text-left shadow-2xl backdrop-blur max-sm:w-full max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:bg-[#15132a] max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]"
      onSubmit={(e) => {
        e.preventDefault();
        const title = ref.current?.value.trim();
        if (!title) return;
        const data = new FormData();
        data.set("title", title);
        start(async () => {
          const res = await addTask(undefined, data);
          if (res?.error) return setError(res.error);
          onParked(title);
          onClose();
        });
      }}
    >
      <label htmlFor="park-input" className="mb-1 block text-[13.5px] font-medium text-white">Park a thought</label>
      <p className="mb-2.5 text-[12px] text-white/55">It goes to Unplanned. Back to work.</p>
      <input
        ref={ref}
        id="park-input"
        // Opened on purpose (T or the button): the one field takes focus.
        autoFocus
        autoComplete="off"
        maxLength={300}
        disabled={pending}
        placeholder="Reply to Karim about the logo…"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
        className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-[14px] text-white outline-none placeholder:text-white/35 focus:border-white/40 pointer-coarse:min-h-11 pointer-coarse:text-[16px]"
      />
      {error && <p className="mt-1.5 text-[12px] text-[#fca5a5]">{error}</p>}
      <p className="mt-2 text-[11.5px] text-white/40 max-sm:hidden pointer-coarse:hidden">Enter to save · Esc to close</p>
      {/* Touch has no Enter or Esc to lean on. */}
      <div className="mt-3 hidden justify-end gap-2 max-sm:flex pointer-coarse:flex">
        <button type="button" onClick={onClose} className="min-h-11 rounded-full px-4 text-[14px] font-medium text-white/70 hover:bg-white/10">
          Cancel
        </button>
        <button type="submit" disabled={pending} className="min-h-11 rounded-full bg-white px-5 text-[14px] font-semibold text-[#15132a] disabled:opacity-60">
          {pending ? "Parking…" : "Park it"}
        </button>
      </div>
    </form>
  );
}
