"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { stagesOf, type Pipeline, type StageDef } from "@/lib/stages";
import { PipelineEditor } from "@/components/pipeline-editor";
import { t } from "@/lib/i18n";

// Customize → Pipeline (2026-12-06): first the stages as they are, as a row of
// chips with their leads and chance to win; Edit opens the full editor. Members
// see the preview only.

export function PipelinePreview({ stages, counts, canEdit }: { stages: Pipeline; counts: Record<string, number>; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  if (editing && canEdit) {
    return (
      <>
        <div className="mb-4 flex justify-end">
          <button type="button" className="btn btn-sm" onClick={() => setEditing(false)}>
            {t("pipelineSettings.doneEditing")}
          </button>
        </div>
        <PipelineEditor stages={stages} counts={counts} canEdit />
      </>
    );
  }
  const open = stagesOf(stages, "inbound");
  const outbound = stagesOf(stages, "outbound");
  const closed = stages.filter((s) => s.kind !== "open");
  return (
    <section className="sheet p-5" aria-labelledby="pipeline-preview">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 id="pipeline-preview" className="font-medium">
          {t("pipelineSettings.previewTitle", { n: open.length })}
        </h3>
        {canEdit && (
          <button type="button" className="btn btn-sm" onClick={() => setEditing(true)}>
            <Pencil size={14} aria-hidden /> {t("pipelineSettings.edit")}
          </button>
        )}
      </div>
      <Chips stages={open} counts={counts} />
      <h3 className="mt-5 mb-3 text-[13.5px] font-medium text-muted">{t("pipelineSettings.previewOutbound", { n: outbound.length })}</h3>
      <Chips stages={outbound} counts={counts} />
      <p className="mt-4 flex flex-wrap gap-2 text-[12.5px] text-muted">
        {closed.map((s) => (
          <span key={s.key} className="rounded-full bg-tint px-2.5 py-1">
            {s.label}
          </span>
        ))}
      </p>
    </section>
  );
}

/** A track's stages as a row of chips joined by short lines. Outbound chips show only their leads. */
function Chips({ stages, counts }: { stages: StageDef[]; counts: Record<string, number> }) {
  return (
    <ol className="flex flex-wrap items-center gap-2">
      {stages.map((s, i) => (
        <li key={s.key} className="flex items-center gap-2">
          <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-[13.5px]">
            <span className="font-medium text-ink">{s.label}</span>
            <span className="num text-[12px] text-muted">
              {s.track === "inbound" ? t("pipelineSettings.chipLine", { n: counts[s.key] ?? 0, chance: Math.round(s.weight * 100) }) : counts[s.key] ?? 0}
            </span>
          </span>
          {i < stages.length - 1 && <span aria-hidden className="h-px w-3 bg-line-strong" />}
        </li>
      ))}
    </ol>
  );
}
