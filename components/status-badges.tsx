import { PIECE_STATUS_LABEL, type PieceStatus } from "@/lib/content";
import { Pill, type Tone } from "./ui/pill";

// One badge per kind of status, so the same state reads the same everywhere.
// Project statuses: StatusBadge (components/projects/status.tsx). Invoices: InvoiceBadge.

/** A lead's stage: open stages are neutral, Won good, On hold due, Lost late. `label` is the workspace's name for it (stageLabel). */
export function StageBadge({ stage, label }: { stage: string; label: string }) {
  const tone: Tone = stage === "won" ? "good" : stage === "lost" ? "late" : stage === "on_hold" ? "due" : "neutral";
  return <Pill tone={tone} dot={tone !== "neutral"}>{label}</Pill>;
}

export const DOCUMENT_STATUSES = ["draft", "sent", "accepted", "signed", "declined"] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/** Sent waits on the client, like a sent invoice: neutral. Their answer gets the color. */
export const DOCUMENT_STATUS: Record<DocumentStatus, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "neutral" },
  accepted: { label: "Accepted", tone: "good" },
  signed: { label: "Signed", tone: "good" },
  declined: { label: "Declined", tone: "late" },
};

export function DocumentBadge({ status }: { status: string }) {
  const s = DOCUMENT_STATUS[status as DocumentStatus] ?? DOCUMENT_STATUS.draft;
  return <Pill tone={s.tone} dot={status !== "draft"}>{s.label}</Pill>;
}

/** Where a content piece is: published is good, rejected late, the rest neutral. */
export function ContentBadge({ status }: { status: string }) {
  return (
    <Pill tone={status === "published" ? "good" : status === "scheduled" ? "primary" : status === "rejected" ? "late" : "neutral"} dot={status !== "idea"}>
      {PIECE_STATUS_LABEL[status as PieceStatus] ?? status}
    </Pill>
  );
}
