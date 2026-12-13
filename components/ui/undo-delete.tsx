"use client";

import { useTransition } from "react";
import { Trash2 } from "lucide-react";
import { useToast } from "./toaster";

/**
 * Deletes right away, then offers Undo. `remove` returns the deleted row and
 * `restore` puts that row back.
 */
export function UndoDelete<T>({
  label,
  what,
  remove,
  restore,
  reveal = true,
}: {
  /** Accessible name, e.g. 'Delete payment of 20 000 DA'. */
  label: string;
  /** Shown in the toast, e.g. 'Payment'. */
  what: string;
  remove: () => Promise<T | null>;
  restore: (snapshot: T) => Promise<void>;
  reveal?: boolean;
}) {
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const snapshot = await remove();
          if (!snapshot) return;
          toast({
            title: `${what} deleted`,
            action: { label: "Undo", onClick: () => restore(snapshot) },
          });
        })
      }
      className={`icon-btn relative z-10 hover:!bg-late-soft hover:!text-late ${reveal ? "reveal" : ""}`}
    >
      <Trash2 size={15} aria-hidden />
    </button>
  );
}
