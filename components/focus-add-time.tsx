"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Modal } from "./ui/modal";
import { TimeEntryForm, type TypeInfo } from "./time-parts";
import type { ContextOptions } from "@/lib/work-context";

/** "+ Add time": time worked away from the timer, in a modal. */
export function AddTimeButton({ today, options, types }: { today: string; options: ContextOptions; types: TypeInfo[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="btn btn-sm">
        <Plus size={14} aria-hidden /> Add time
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Add time by hand" description="Work you did without the timer running.">
        <TimeEntryForm today={today} options={options} types={types} onSuccess={() => setOpen(false)} />
      </Modal>
    </>
  );
}
