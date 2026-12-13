import { INVOICE_STATE_LABEL, type InvoiceState } from "@/lib/money";
import { Pill, type Tone } from "./ui/pill";

const TONE: Record<InvoiceState, Tone> = {
  draft: "neutral",
  sent: "neutral",
  partial: "due",
  paid: "good",
  overdue: "late",
  void: "faint",
};

export function InvoiceBadge({ state }: { state: InvoiceState }) {
  return <Pill tone={TONE[state]} dot={state !== "draft" && state !== "void"}>{INVOICE_STATE_LABEL[state]}</Pill>;
}
