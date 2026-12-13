"use client";

import { useId, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import {
  addCustomFieldAction,
  removeCustomFieldAction,
  renameCustomField,
  setCustomFieldInList,
  setCustomFieldOptions,
  shiftCustomFieldAction,
} from "@/app/actions/custom-fields";
import type { FormState } from "@/app/actions/auth";
import { CUSTOM_KINDS, type CustomEntity, type CustomField, type CustomKind } from "@/lib/custom-values";
import { t } from "@/lib/i18n";
import { ActionForm, SubmitButton } from "./action-form";
import { ConfirmDialog } from "./ui/confirm-dialog";
import { FieldGroup } from "./ui/field-group";
import { useToast } from "./ui/toaster";

/** Settings → Custom fields (P4.4): the fields on clients and on projects. */
export function CustomFieldsEditor({ fields, canEdit }: { fields: CustomField[]; canEdit: boolean }) {
  return (
    <div className="space-y-8">
      {!canEdit && <p className="rounded-xl bg-tint px-4 py-3 text-[13px] text-muted">{t("customFields.readOnly")}</p>}
      <EntityFields entity="client" fields={fields.filter((f) => f.entity === "client")} canEdit={canEdit} />
      <EntityFields entity="project" fields={fields.filter((f) => f.entity === "project")} canEdit={canEdit} />
    </div>
  );
}

function EntityFields({ entity, fields, canEdit }: { entity: CustomEntity; fields: CustomField[]; canEdit: boolean }) {
  const uid = useId();
  const [kind, setKind] = useState<CustomKind>("text");
  const client = entity === "client";
  return (
    <FieldGroup title={t(client ? "customFields.clientsTitle" : "customFields.projectsTitle")} description={t(client ? "customFields.clientsHint" : "customFields.projectsHint")}>
      {fields.length ? (
        <ol className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {fields.map((f, i) => (
            <FieldRow key={f.id} field={f} canEdit={canEdit} first={i === 0} last={i === fields.length - 1} />
          ))}
        </ol>
      ) : (
        <p className="rounded-2xl border border-dashed border-line px-4 py-4 text-[13.5px] text-muted">{t("customFields.empty")}</p>
      )}

      {canEdit && (
        <ActionForm action={addCustomFieldAction} resetOnSuccess successText={t("customFields.added")} onSuccess={() => setKind("text")} className="mt-4 space-y-3">
          <input type="hidden" name="entity" value={entity} />
          <div>
            <label htmlFor={`${uid}-name`} className="label">{t("customFields.addName")}</label>
            <input id={`${uid}-name`} name="label" required maxLength={40} className="input" placeholder={t("customFields.addPlaceholder")} />
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-44 flex-1">
              <label htmlFor={`${uid}-kind`} className="label">{t("customFields.addKind")}</label>
              <select id={`${uid}-kind`} name="kind" value={kind} onChange={(e) => setKind(e.target.value as CustomKind)} className="input">
                {CUSTOM_KINDS.map((k) => (
                  <option key={k} value={k}>{t(`customFields.kinds.${k}`)}</option>
                ))}
              </select>
            </div>
            <label className="flex min-h-10 items-center gap-2 text-[14px] whitespace-nowrap">
              <input type="checkbox" name="inList" defaultChecked className="size-4 accent-(--primary)" />
              {t("customFields.inList")}
            </label>
            <SubmitButton pendingText={t("customFields.adding")}>{t("customFields.add")}</SubmitButton>
          </div>
          {kind === "select" && (
            <div>
              <label htmlFor={`${uid}-options`} className="label">{t("customFields.choices")}</label>
              <textarea id={`${uid}-options`} name="options" rows={4} required className="input" aria-describedby={`${uid}-options-hint`} />
              <p id={`${uid}-options-hint`} className="mt-1 text-[12.5px] text-muted">{t("customFields.choicesHint")}</p>
            </div>
          )}
        </ActionForm>
      )}
    </FieldGroup>
  );
}

/** Saves an edit and says so; on an error, says why and undoes it on screen. */
function useSave() {
  const toast = useToast();
  const [pending, start] = useTransition();
  const save = (run: () => Promise<FormState>, undo: () => void = () => {}) =>
    start(async () => {
      const res = await run();
      if (res?.error) {
        undo();
        toast({ title: res.error, tone: "error" });
      } else toast({ title: t("customFields.saved") });
    });
  return { pending, save };
}

function FieldRow({ field, canEdit, first, last }: { field: CustomField; canEdit: boolean; first: boolean; last: boolean }) {
  const { pending, save } = useSave();
  const toast = useToast();
  const uid = useId();
  const [choices, setChoices] = useState(false);

  return (
    <li className="px-4 py-2.5" aria-busy={pending}>
      <div className="flex items-center gap-2">
        <input
          aria-label={t("customFields.nameOf", { field: field.label })}
          defaultValue={field.label}
          readOnly={!canEdit}
          maxLength={40}
          className="input min-w-0 flex-1 border-transparent bg-transparent font-medium read-only:cursor-default hover:border-line focus:border-primary read-only:hover:border-transparent"
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.currentTarget.value = field.label;
              e.currentTarget.blur();
            }
          }}
          onBlur={(e) => {
            const input = e.currentTarget;
            const next = input.value.trim();
            if (!canEdit || next === field.label) return;
            save(() => renameCustomField(field.id, next), () => (input.value = field.label));
          }}
        />
        {canEdit && (
          <span className="flex shrink-0 items-center">
            <button type="button" className="icon-btn hit size-9" disabled={first || pending} aria-label={t("customFields.moveUp", { field: field.label })} title={t("customFields.moveUp", { field: field.label })} onClick={() => save(() => shiftCustomFieldAction(field.id, -1))}>
              <ArrowUp size={16} aria-hidden />
            </button>
            <button type="button" className="icon-btn hit size-9" disabled={last || pending} aria-label={t("customFields.moveDown", { field: field.label })} title={t("customFields.moveDown", { field: field.label })} onClick={() => save(() => shiftCustomFieldAction(field.id, 1))}>
              <ArrowDown size={16} aria-hidden />
            </button>
            <ConfirmDialog
              trigger={<Trash2 size={16} aria-hidden />}
              triggerClassName="icon-btn hit size-9 text-late"
              triggerLabel={t("customFields.removeLabel", { field: field.label })}
              title={t("customFields.removeTitle", { field: field.label })}
              confirmLabel={t("customFields.removeConfirm")}
              action={async () => {
                const res = await removeCustomFieldAction(field.id);
                toast(res?.error ? { title: res.error, tone: "error" } : { title: t("customFields.removed") });
              }}
            >
              {t(field.entity === "client" ? "customFields.removeBodyClient" : "customFields.removeBodyProject")}
            </ConfirmDialog>
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-3 text-[13px]">
        <span className="text-muted">{t(`customFields.kinds.${field.kind}`)}</span>
        <label className="flex items-center gap-1.5 whitespace-nowrap">
          <input
            type="checkbox"
            defaultChecked={field.inList}
            disabled={!canEdit || pending}
            aria-label={t("customFields.inListOf", { field: field.label })}
            className="size-4 accent-(--primary)"
            onChange={(e) => {
              const box = e.currentTarget;
              save(() => setCustomFieldInList(field.id, box.checked), () => (box.checked = !box.checked));
            }}
          />
          {t("customFields.inList")}
        </label>
        {canEdit && field.kind === "select" && (
          <button type="button" className="text-primary hover:underline" aria-expanded={choices} aria-controls={`${uid}-choices`} onClick={() => setChoices((v) => !v)}>
            {t("customFields.editChoices")}
          </button>
        )}
      </div>
      {field.kind === "select" && !choices && <p className="mt-1 truncate pl-3 text-[13px] text-muted">{field.options.join(" · ")}</p>}
      {field.kind === "select" && choices && (
        <form
          id={`${uid}-choices`}
          className="mt-2 space-y-2 pl-3"
          onSubmit={(e) => {
            e.preventDefault();
            const text = String(new FormData(e.currentTarget).get("options") ?? "");
            save(async () => {
              const res = await setCustomFieldOptions(field.id, text);
              if (!res?.error) setChoices(false);
              return res;
            });
          }}
        >
          <label htmlFor={`${uid}-opts`} className="label">{t("customFields.choicesOf", { field: field.label })}</label>
          <textarea id={`${uid}-opts`} name="options" rows={Math.min(8, field.options.length + 1)} defaultValue={field.options.join("\n")} className="input" aria-describedby={`${uid}-opts-hint`} />
          <p id={`${uid}-opts-hint`} className="text-[12.5px] text-muted">{t("customFields.choicesHint")}</p>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={pending}>{t("customFields.saveChoices")}</button>
            <button type="button" className="btn" onClick={() => setChoices(false)}>{t("customFields.cancel")}</button>
          </div>
        </form>
      )}
    </li>
  );
}
