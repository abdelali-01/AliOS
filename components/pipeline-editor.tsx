"use client";

import { useTransition } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { addLeadStage, removeLeadStage, renameLeadStage, setLeadStageChance, shiftLeadStage } from "@/app/actions/lead-stages";
import type { FormState } from "@/app/actions/auth";
import { stagesOf, type Pipeline, type StageDef, type Track } from "@/lib/stages";
import { t } from "@/lib/i18n";
import { ActionForm, SubmitButton } from "./action-form";
import { ConfirmDialog } from "./ui/confirm-dialog";
import { FieldGroup } from "./ui/field-group";
import { useToast } from "./ui/toaster";

/**
 * Settings → Pipeline (P4.3): rename, reweight, reorder, add and delete the
 * workspace's lead stages, inbound and outbound (P4.5) each in their own list.
 */
export function PipelineEditor({ stages, counts, canEdit }: { stages: Pipeline; counts: Record<string, number>; canEdit: boolean }) {
  const closed = stages.filter((s) => s.kind !== "open");
  const leads = (key: string) => {
    const n = counts[key] ?? 0;
    return n === 1 ? t("pipelineSettings.leadsOne") : t("pipelineSettings.leadsMany", { n });
  };

  return (
    <div className="space-y-8">
      {!canEdit && <p className="rounded-xl bg-tint px-4 py-3 text-[13px] text-muted">{t("pipelineSettings.readOnly")}</p>}

      <TrackStages track="inbound" stages={stages} counts={counts} canEdit={canEdit} leads={leads} />
      <TrackStages track="outbound" stages={stages} counts={counts} canEdit={canEdit} leads={leads} />

      <FieldGroup title={t("pipelineSettings.closedTitle")} description={t("pipelineSettings.closedHint")}>
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {closed.map((s) => (
            <li key={s.key} className="flex items-center gap-3 px-4 py-2.5">
              <NameInput stage={s} canEdit={canEdit} />
              <span className="num shrink-0 text-[13px] text-muted">{leads(s.key)}</span>
            </li>
          ))}
        </ul>
      </FieldGroup>
    </div>
  );
}

/** One track's open stages: rows in order, then the add form. Outbound stages have no chance to win. */
function TrackStages({ track, stages, counts, canEdit, leads }: { track: Track; stages: Pipeline; counts: Record<string, number>; canEdit: boolean; leads: (key: string) => string }) {
  const open = stagesOf(stages, track);
  const inbound = track === "inbound";
  const id = `ps-new-${track}`;
  return (
    <FieldGroup title={t(inbound ? "pipelineSettings.openTitle" : "pipelineSettings.outboundTitle")} description={t(inbound ? "pipelineSettings.openHint" : "pipelineSettings.outboundHint")}>
      <ol className="divide-y divide-line rounded-2xl border border-line bg-surface">
        {open.map((s, i) => (
          <StageRow key={s.key} stage={s} leads={leads(s.key)} canEdit={canEdit} first={i === 0} last={i === open.length - 1} others={open.filter((o) => o.key !== s.key)} count={counts[s.key] ?? 0} />
        ))}
      </ol>
      {canEdit && (
        <ActionForm action={addLeadStage} resetOnSuccess successText={t("pipelineSettings.added")} className="mt-4 flex flex-wrap items-end gap-3">
          <input type="hidden" name="track" value={track} />
          <div className="min-w-48 flex-1">
            <label htmlFor={`${id}-name`} className="label">{t("pipelineSettings.addName")}</label>
            <input id={`${id}-name`} name="label" required maxLength={40} className="input" placeholder={t(inbound ? "pipelineSettings.addPlaceholder" : "pipelineSettings.outboundPlaceholder")} />
          </div>
          {inbound && (
            <div className="w-36">
              <label htmlFor={`${id}-chance`} className="label">{t("pipelineSettings.chance")}</label>
              <input id={`${id}-chance`} name="chance" type="number" min={0} max={100} step={1} inputMode="numeric" className="input num" aria-describedby={`${id}-chance-hint`} />
            </div>
          )}
          <SubmitButton pendingText={t("pipelineSettings.adding")}>{t("pipelineSettings.add")}</SubmitButton>
          {inbound && <p id={`${id}-chance-hint`} className="w-full text-[12.5px] text-muted">{t("pipelineSettings.addChanceHint")}</p>}
        </ActionForm>
      )}
    </FieldGroup>
  );
}

/** Saves an edit when it's done (blur or Enter) and says so; on an error, says why and puts the old value back. */
function useSave() {
  const toast = useToast();
  const [pending, start] = useTransition();
  const save = (run: () => Promise<FormState>, undo: () => void) =>
    start(async () => {
      const res = await run();
      if (res?.error) {
        undo();
        toast({ title: res.error, tone: "error" });
      } else toast({ title: t("pipelineSettings.saved") });
    });
  return { pending, save };
}

function NameInput({ stage, canEdit }: { stage: StageDef; canEdit: boolean }) {
  const { pending, save } = useSave();
  return (
    <input
      aria-label={t("pipelineSettings.nameOf", { stage: stage.label })}
      defaultValue={stage.label}
      readOnly={!canEdit}
      disabled={pending}
      maxLength={40}
      className="input min-w-0 flex-1 border-transparent bg-transparent read-only:cursor-default hover:border-line focus:border-primary read-only:hover:border-transparent"
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = stage.label;
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const input = e.currentTarget;
        const next = input.value.trim();
        if (!canEdit || next === stage.label) return;
        save(() => renameLeadStage(stage.key, next), () => (input.value = stage.label));
      }}
    />
  );
}

function StageRow({ stage, leads, count, canEdit, first, last, others }: { stage: StageDef; leads: string; count: number; canEdit: boolean; first: boolean; last: boolean; others: StageDef[] }) {
  const { pending, save } = useSave();
  const toast = useToast();
  const chance = Math.round(stage.weight * 100);

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5" aria-busy={pending}>
      <NameInput stage={stage} canEdit={canEdit} />
      <span className="num shrink-0 text-[13px] text-muted">{leads}</span>
      {stage.track === "inbound" && (
        <span className="flex shrink-0 items-center gap-1">
          <input
            type="number"
            min={0}
            max={100}
            step={1}
            inputMode="numeric"
            aria-label={t("pipelineSettings.chanceOf", { stage: stage.label })}
            title={t("pipelineSettings.chance")}
            defaultValue={chance}
            readOnly={!canEdit}
            className="input num w-[4.5rem] text-right"
            onBlur={(e) => {
              const input = e.currentTarget;
              const next = Number(input.value);
              if (!canEdit || next === chance || input.value === "") {
                input.value = String(chance);
                return;
              }
              save(() => setLeadStageChance(stage.key, next), () => (input.value = String(chance)));
            }}
          />
          <span aria-hidden className="text-[13px] text-muted">%</span>
        </span>
      )}
      {canEdit && (
        <span className="flex shrink-0 items-center">
          <button type="button" className="icon-btn hit size-9" disabled={first || pending} aria-label={t("pipelineSettings.moveUp", { stage: stage.label })} title={t("pipelineSettings.moveUp", { stage: stage.label })} onClick={() => save(() => shiftLeadStage(stage.key, -1), () => {})}>
            <ArrowUp size={16} aria-hidden />
          </button>
          <button type="button" className="icon-btn hit size-9" disabled={last || pending} aria-label={t("pipelineSettings.moveDown", { stage: stage.label })} title={t("pipelineSettings.moveDown", { stage: stage.label })} onClick={() => save(() => shiftLeadStage(stage.key, 1), () => {})}>
            <ArrowDown size={16} aria-hidden />
          </button>
          {others.length === 0 ? (
            <button type="button" className="icon-btn hit size-9" disabled aria-label={t("pipelineSettings.removeLabel", { stage: stage.label })} title={t(stage.track === "inbound" ? "pipelineSettings.lastOne" : "pipelineSettings.outboundLastOne")}>
              <Trash2 size={16} aria-hidden />
            </button>
          ) : (
            <ConfirmDialog
              trigger={<Trash2 size={16} aria-hidden />}
              triggerClassName="icon-btn hit size-9 text-late"
              triggerLabel={t("pipelineSettings.removeLabel", { stage: stage.label })}
              title={t("pipelineSettings.removeTitle", { stage: stage.label })}
              confirmLabel={t("pipelineSettings.removeConfirm")}
              action={async (data) => {
                const res = await removeLeadStage(stage.key, String(data.get("moveTo") ?? ""));
                toast(res?.error ? { title: res.error, tone: "error" } : { title: t("pipelineSettings.removed") });
              }}
            >
              <p className="mb-4">{count ? t("pipelineSettings.removeBody", { n: count }) : t("pipelineSettings.removeEmpty")}</p>
              <label htmlFor={`ps-move-${stage.key}`} className="label">{t("pipelineSettings.moveTo")}</label>
              {/* Keyed by the order, so a reorder resets the default to the first stage left. */}
              <select key={others.map((o) => o.key).join()} id={`ps-move-${stage.key}`} name="moveTo" className="input" defaultValue={others[0].key}>
                {others.map((o) => (
                  <option key={o.key} value={o.key}>{o.label}</option>
                ))}
              </select>
            </ConfirmDialog>
          )}
        </span>
      )}
    </li>
  );
}
