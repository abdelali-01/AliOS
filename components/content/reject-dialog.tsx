"use client";

import { useState, useTransition } from "react";
import { setContentStatus } from "@/app/actions/content";
import { rejectPiece } from "@/app/actions/pipeline";
import { Modal } from "../ui/modal";
import { useToast } from "../ui/toaster";

/** Asks for an optional reason, then takes the piece off the board. The toast can undo it. */
export function RejectDialog({
  piece,
  onClose,
  onRejected,
}: {
  piece: { id: string; title: string } | null;
  onClose: () => void;
  /** Called before the save, to hide the piece at once. */
  onRejected?: (id: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();

  const close = () => {
    setReason("");
    setError(null);
    onClose();
  };

  return (
    <Modal open={!!piece} onClose={close} title={piece ? `Reject “${piece.title}”?` : "Reject"} description="It leaves the board. You'll find it under the Rejected filter.">
      {piece && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              onRejected?.(piece.id);
              const res = await rejectPiece(piece.id, reason);
              if ("error" in res) {
                setError(res.error ?? "Couldn't reject it.");
                return;
              }
              toast({ title: `“${piece.title}” rejected`, action: { label: "Undo", onClick: () => setContentStatus(piece.id, res.previous) } });
              close();
            });
          }}
        >
          <div>
            <label htmlFor="reject-reason" className="label">Why (optional)</label>
            <textarea
              id="reject-reason"
              dir="auto"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Too generic, no stakes"
              className="input"
            />
          </div>
          {error && <p role="alert" className="text-[13.5px] text-late">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} className="btn btn-ghost">Cancel</button>
            <button type="submit" disabled={pending} className="btn btn-primary">{pending ? "Rejecting…" : "Reject idea"}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
