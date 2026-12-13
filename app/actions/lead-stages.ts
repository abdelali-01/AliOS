"use server";

import { refresh } from "next/cache";
import { requireWorkspace } from "@/lib/auth";
import { addStage, removeStage, shiftStage, updateStage } from "@/lib/pipeline";
import { asFormState } from "@/lib/ops/errors";
import { isTrack, type Track } from "@/lib/stages";
import type { TenantScope } from "@/lib/scope";
import { t } from "@/lib/i18n";
import type { FormState } from "./auth";

// Settings → Pipeline (P4.3): the workspace's lead stages. They're the
// workspace's, so owners and admins change them, like the business profile.

async function run(job: (scope: TenantScope) => Promise<unknown>, notice?: string): Promise<FormState> {
  const { workspace, scope } = await requireWorkspace();
  if (workspace.role !== "owner" && workspace.role !== "admin") return { error: t("team.notAllowed") };
  const res = await asFormState(() => job(scope));
  if ("error" in res) return res;
  refresh();
  return notice ? { ok: true, notice } : { ok: true };
}

export async function addLeadStage(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = String(formData.get("chance") ?? "").trim();
  const chance = raw ? Number(raw) : undefined;
  const track = isTrack(formData.get("track")) ? (formData.get("track") as Track) : "inbound";
  return run((scope) => addStage(scope, String(formData.get("label") ?? ""), chance, track));
}

export async function renameLeadStage(key: string, label: string) {
  return run((scope) => updateStage(scope, key, { label }));
}

export async function setLeadStageChance(key: string, chance: number) {
  return run((scope) => updateStage(scope, key, { chance }));
}

export async function shiftLeadStage(key: string, direction: -1 | 1) {
  return run((scope) => shiftStage(scope, key, direction === -1 ? -1 : 1));
}

export async function removeLeadStage(key: string, moveTo: string) {
  return run((scope) => removeStage(scope, key, moveTo));
}
