import type { Decision } from "@/lib/db/schema";
import { relativeDay } from "@/lib/dates";
import { addDecision, deleteDecision, restoreDecision } from "@/app/actions/deals";
import { ActionForm, SubmitButton } from "../action-form";
import { EmptyState } from "../ui/empty-state";
import { Section } from "../ui/section";
import { UndoDelete } from "../ui/undo-delete";
import { ModalButton } from "../ui/modal";
import { Plus } from "lucide-react";

export function DecisionsTab({ dealId, decisions, today }: { dealId: string; decisions: Decision[]; today: string }) {
  const newDecision = (
    <ModalButton className="btn btn-sm" trigger={<><Plus size={14} aria-hidden /> New decision</>} title="Record a decision" description="What was agreed, and why.">
    <ActionForm action={addDecision} resetOnSuccess successText="Decision added" className="space-y-4">
      <input type="hidden" name="dealId" value={dealId} />
      <div>
        <label htmlFor="d-summary" className="label">What was decided</label>
        <textarea id="d-summary" name="summary" rows={2} required className="input" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="d-on" className="label">Date</label>
          <input id="d-on" name="decidedOn" type="date" required defaultValue={today} className="input" />
        </div>
        <div>
          <label htmlFor="d-by" className="label">Decided by</label>
          <input id="d-by" name="decidedBy" className="input" placeholder="Client, me, both" />
        </div>
      </div>
      <div>
        <label htmlFor="d-why" className="label">Why</label>
        <textarea id="d-why" name="why" rows={2} className="input" />
      </div>
      <SubmitButton pendingText="Adding…">Add decision</SubmitButton>
    </ActionForm>
    </ModalButton>
  );
  return (
    <div>
      <Section title="Decision log" description="What was agreed, so scope changes have a paper trail." action={decisions.length > 0 && newDecision}>
        {decisions.length === 0 ? (
          <EmptyState scene="documents" title="Nothing decided yet" action={newDecision}>Record agreements on scope, price or timing as they happen.</EmptyState>
        ) : (
          <ol className="relative ml-2 border-l-2 border-line">
            {decisions.map((d) => (
              <li key={d.id} className="group relative pb-5 pl-6 last:pb-0">
                <span aria-hidden className="absolute top-1.5 -left-[7px] size-3 rounded-full border-2 border-surface bg-primary" />
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{d.summary}</p>
                    {(d.why || d.decidedBy) && (
                      <p className="mt-0.5 whitespace-pre-line text-muted">
                        {d.decidedBy && <span className="font-medium text-ink">{d.decidedBy}. </span>}
                        {d.why}
                      </p>
                    )}
                    <p className="num mt-1 text-[12.5px] text-faint">{relativeDay(d.decidedOn, today)}</p>
                  </div>
                  <UndoDelete
                    label={`Delete decision "${d.summary}"`}
                    what="Decision"
                    remove={deleteDecision.bind(null, dealId, d.id)}
                    restore={restoreDecision}
                  />
                </div>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  );
}
