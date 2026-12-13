import { AUDIENCES, AUDIENCE_LABEL, IDEA_SOURCES, IDEA_SOURCE_LABEL, ROTATIONS, ROTATION_LABEL } from "@/lib/content";
import { savePipelineFields } from "@/app/actions/pipeline";
import type { ContentPiece } from "@/lib/db/schema";
import { ActionForm, SubmitButton } from "../action-form";
import { Collapsible } from "../ui/collapsible";

/** The weekly pipeline's notes on a piece: where the idea came from, its score and why. Folded by default. */
export function PipelineSection({ piece }: { piece: ContentPiece }) {
  const filled = [piece.audience, piece.rotation, piece.angle, piece.hookType, piece.source, piece.score, piece.why, piece.runId, piece.durationSec].filter(
    (v) => v != null && v !== "",
  ).length;
  const select = (id: string, name: string, label: string, value: string | null, options: readonly (readonly [string, string])[]) => (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <select id={id} name={name} defaultValue={value ?? ""} className="input">
        <option value="">None</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );

  return (
    <section aria-label="Pipeline">
      <Collapsible summary={<span className="heading text-[15px] text-ink">Pipeline</span>} count={filled || undefined}>
        <div className="space-y-4 pt-1">
          {(piece.proposedBy || piece.runId) && (
            <p className="text-[13px] text-muted">
              {piece.proposedBy === "claude" ? "Proposed by Claude" : "Your idea"}
              {piece.runId && <> in run <span className="num font-medium text-ink">{piece.runId}</span></>}
            </p>
          )}
          {piece.why && (
            <p dir="auto" className="rounded-lg bg-tint px-3 py-2 text-[13.5px]">
              <span className="font-medium">Why: </span>
              {piece.why}
            </p>
          )}
          {piece.scoreBreakdown && Object.keys(piece.scoreBreakdown).length > 0 && (
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-[13px]">
              {Object.entries(piece.scoreBreakdown).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted capitalize">{k}</dt>
                  <dd className="num text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          <ActionForm action={savePipelineFields} successText="Pipeline saved" className="space-y-3">
            <input type="hidden" name="id" value={piece.id} />
            <input type="hidden" name="proposedBy" value={piece.proposedBy ?? "me"} />
            <div className="grid grid-cols-2 gap-3">
              {select("p-audience", "audience", "Audience", piece.audience, AUDIENCES.map((a) => [a, AUDIENCE_LABEL[a]] as const))}
              {select("p-rotation", "rotation", "Rotation", piece.rotation, ROTATIONS.map((r) => [r, ROTATION_LABEL[r]] as const))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="p-angle" className="label">Angle</label>
                <input id="p-angle" name="angle" maxLength={60} defaultValue={piece.angle ?? ""} placeholder="decoder" className="input" />
              </div>
              <div>
                <label htmlFor="p-hook-type" className="label">Hook type</label>
                <input id="p-hook-type" name="hookType" maxLength={60} defaultValue={piece.hookType ?? ""} placeholder="number first" className="input" />
              </div>
            </div>
            {select("p-source", "source", "Source", piece.source, IDEA_SOURCES.map((s) => [s, IDEA_SOURCE_LABEL[s]] as const))}
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="p-score" className="label">Score</label>
                <input id="p-score" name="score" type="number" inputMode="numeric" min={0} max={100} defaultValue={piece.score ?? ""} className="input" />
              </div>
              <div>
                <label htmlFor="p-duration" className="label">Length (s)</label>
                <input id="p-duration" name="durationSec" type="number" inputMode="numeric" min={0} defaultValue={piece.durationSec ?? ""} className="input" />
              </div>
              <div>
                <label htmlFor="p-run" className="label">Run</label>
                <input id="p-run" name="runId" maxLength={40} defaultValue={piece.runId ?? ""} placeholder="2026-W44" className="input" />
              </div>
            </div>
            <div>
              <label htmlFor="p-why" className="label">Why</label>
              <textarea id="p-why" name="why" dir="auto" rows={2} maxLength={1000} defaultValue={piece.why ?? ""} className="input" />
            </div>
            <SubmitButton pendingText="Saving…">Save</SubmitButton>
          </ActionForm>
        </div>
      </Collapsible>
    </section>
  );
}
