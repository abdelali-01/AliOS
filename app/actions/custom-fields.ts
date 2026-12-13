"use server";

import { refresh } from "next/cache";
import { requireWorkspace } from "@/lib/auth";
import { addCustomField, removeCustomField, setCustomValues, shiftCustomField, updateCustomField } from "@/lib/custom-fields";
import { CUSTOM_ENTITIES, type CustomEntity } from "@/lib/custom-values";
import { asFormState } from "@/lib/ops/errors";
import type { TenantScope } from "@/lib/scope";
import { t } from "@/lib/i18n";
import type { FormState } from "./auth";

// Custom fields (P4.4). Which fields exist is the workspace's choice, so owners
// and admins make it (Settings → Custom fields). Anyone in the workspace fills them in.

async function manage(job: (scope: TenantScope) => Promise<unknown>, notice?: string): Promise<FormState> {
  const { workspace, scope } = await requireWorkspace();
  if (workspace.role !== "owner" && workspace.role !== "admin") return { error: t("team.notAllowed") };
  const res = await asFormState(() => job(scope));
  if ("error" in res) return res;
  refresh();
  return notice ? { ok: true, notice } : { ok: true };
}

/** One choice per line. */
const lines = (v: FormDataEntryValue | null) => String(v ?? "").split(/\r?\n/);

export async function addCustomFieldAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return manage((scope) =>
    addCustomField(scope, {
      entity: String(formData.get("entity") ?? ""),
      label: String(formData.get("label") ?? ""),
      kind: String(formData.get("kind") ?? ""),
      options: lines(formData.get("options")),
      inList: formData.get("inList") === "on",
    }),
  );
}

export async function renameCustomField(id: string, label: string) {
  return manage((scope) => updateCustomField(scope, id, { label }));
}

export async function setCustomFieldOptions(id: string, options: string) {
  return manage((scope) => updateCustomField(scope, id, { options: lines(options) }));
}

export async function setCustomFieldInList(id: string, inList: boolean) {
  return manage((scope) => updateCustomField(scope, id, { inList }));
}

export async function shiftCustomFieldAction(id: string, direction: -1 | 1) {
  return manage((scope) => shiftCustomField(scope, id, direction === -1 ? -1 : 1));
}

export async function removeCustomFieldAction(id: string) {
  return manage((scope) => removeCustomField(scope, id));
}

/** The custom fields form on a client or project: inputs named cf:<field id>. */
export async function saveCustomValues(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const entity = String(formData.get("entity") ?? "");
  if (!(CUSTOM_ENTITIES as readonly string[]).includes(entity)) return { error: t("customFields.notFound") };
  const input: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (k.startsWith("cf:")) input[k.slice(3)] = String(v);
  const res = await asFormState(() => setCustomValues(scope, entity as CustomEntity, String(formData.get("recordId") ?? ""), input));
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}
