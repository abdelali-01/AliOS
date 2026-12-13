"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { requireWorkspace } from "@/lib/auth";
import { accessGate, decideAccessRequest, isRecordKind, listAccessRequests, requestAccess } from "@/lib/access-requests";
import { switchSessionWorkspace } from "@/lib/workspaces";
import { asFormState } from "@/lib/ops/errors";
import { consumeAttempt } from "@/lib/throttle";
import { ROLES, type Role } from "@/lib/db/schema";
import { t } from "@/lib/i18n";
import type { FormState } from "./auth";

// Request access (PQA.9): see lib/access-requests.ts.

/** "Request access" on /access/[kind]/[id]. */
export async function requestAccessAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireWorkspace();
  const kind = String(formData.get("kind") ?? "");
  if (!isRecordKind(kind)) return { error: t("access.cantRequest") };
  if (!(await consumeAttempt(`access-request:${user.id}`, 5))) return { error: t("errors.tooMany") };
  const res = await asFormState(() => requestAccess(user, kind, String(formData.get("id") ?? "")));
  if ("error" in res) return res;
  refresh();
  return { ok: true, notice: t("access.sent") };
}

/** "Switch to …" for a member who opened a link of another of their workspaces. */
export async function openInWorkspace(formData: FormData) {
  const { user, session } = await requireWorkspace();
  const kind = String(formData.get("kind") ?? "");
  if (!isRecordKind(kind)) redirect("/");
  const gate = await accessGate(user.id, kind, String(formData.get("id") ?? ""));
  if (gate?.state !== "member") redirect("/");
  await switchSessionWorkspace(user.id, session.id, gate.workspaceId);
  refresh();
  // The path comes from the server (the record's own page), never from the form.
  redirect(gate.path);
}

/** Approve or Decline on Settings → Members. Returns the toast text. */
export async function decideAccessAction(formData: FormData): Promise<string> {
  const { scope, workspace } = await requireWorkspace();
  const id = String(formData.get("id") ?? "");
  const decision = formData.get("decision") === "approve" ? "approve" : "decline";
  const role = String(formData.get("role") ?? "member") as Role;
  const name = (await listAccessRequests(scope)).find((r) => r.id === id)?.name ?? "";
  const res = await asFormState(() => decideAccessRequest(scope, workspace.role, id, decision, ROLES.includes(role) ? role : "member"));
  refresh();
  if ("error" in res) return res.error;
  return decision === "approve" ? t("access.approved", { name }) : t("access.declined");
}
