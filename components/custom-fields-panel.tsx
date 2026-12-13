"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { saveCustomValues } from "@/app/actions/custom-fields";
import { showCustomValue, type CustomEntity, type CustomField } from "@/lib/custom-values";
import type { CustomValues } from "@/lib/db/schema";
import { t } from "@/lib/i18n";
import { ActionForm, SubmitButton } from "./action-form";

/**
 * A client's or project's custom fields (P4.4): read them, or edit them all in
 * one form. It sits in a page's side column: `boxed` matches a sheet there (the
 * client's Details), otherwise a hairline section (the project's About).
 */
export function CustomFieldsPanel({ entity, recordId, fields, values, canSetUp, boxed = false }: { entity: CustomEntity; recordId: string; fields: CustomField[]; values: CustomValues; canSetUp: boolean; boxed?: boolean }) {
  const [editing, setEditing] = useState(false);
  const uid = useId();
  if (!fields.length && !canSetUp) return null;

  return (
    <section aria-labelledby={`${uid}-title`} className={boxed ? "sheet p-4" : ""}>
      <div className={`mb-3 flex items-center justify-between gap-3 ${boxed ? "" : "border-b border-line pb-2.5"}`}>
        <h2 id={`${uid}-title`} className="heading">{t("customFields.panelTitle")}</h2>
        {fields.length > 0 && !editing && (
          <button type="button" className="btn btn-ghost -my-1" onClick={() => setEditing(true)}>
            <Pencil size={14} aria-hidden /> {t("customFields.edit")}
          </button>
        )}
      </div>

      {!fields.length ? (
        <p className="text-[13.5px] text-muted">
          {t("customFields.panelEmpty")}{" "}
          <Link href="/settings/fields" className="text-primary hover:underline">{t("customFields.panelSetUp")}</Link>
        </p>
      ) : editing ? (
        <ActionForm action={saveCustomValues} successText={t("customFields.saved")} onSuccess={() => setEditing(false)} className="space-y-3">
          <input type="hidden" name="entity" value={entity} />
          <input type="hidden" name="recordId" value={recordId} />
          {fields.map((f) => (
            <div key={f.id}>
              <label htmlFor={`${uid}-${f.id}`} className="label">{f.label}</label>
              <FieldInput id={`${uid}-${f.id}`} field={f} value={values[f.id]} />
            </div>
          ))}
          <div className="flex gap-2 pt-1">
            <SubmitButton pendingText={t("customFields.saving")}>{t("customFields.save")}</SubmitButton>
            <button type="button" className="btn" onClick={() => setEditing(false)}>{t("customFields.cancel")}</button>
          </div>
        </ActionForm>
      ) : (
        <dl className="space-y-1.5 text-[13.5px]">
          {fields.map((f) => {
            const shown = showCustomValue(f, values[f.id]);
            return (
              <div key={f.id} className="flex justify-between gap-4">
                <dt className="shrink-0 text-muted">{f.label}</dt>
                <dd className={`min-w-0 break-words text-right ${shown ? "" : "text-faint"}`}>{shown || t("customFields.notSet")}</dd>
              </div>
            );
          })}
        </dl>
      )}
    </section>
  );
}

function FieldInput({ id, field, value }: { id: string; field: CustomField; value: string | number | undefined }) {
  const name = `cf:${field.id}`;
  const current = value === undefined ? "" : String(value);
  switch (field.kind) {
    case "select":
      return (
        <select id={id} name={name} defaultValue={current} className="input">
          <option value="">{t("customFields.choose")}</option>
          {field.options.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      );
    case "date":
      return <input id={id} name={name} type="date" defaultValue={current} className="input" />;
    case "number":
      return <input id={id} name={name} inputMode="decimal" defaultValue={current} className="input num" />;
    default:
      return <input id={id} name={name} maxLength={500} defaultValue={current} className="input" />;
  }
}
