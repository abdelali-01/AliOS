"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { requireAuth, requireSignedIn, requireWorkspace } from "@/lib/auth";
import { switchSessionWorkspace } from "@/lib/workspaces";
import { clearSession } from "@/lib/session";
import { revokeCurrentSession } from "@/lib/sessions";
import { createPaidTeamWorkspace, deleteWorkspace, restoreWorkspace } from "@/lib/workspace-lifecycle";
import { acceptInvite, changeRole, inviteMember, leaveWorkspace, listMembers, removeMember, renameWorkspace, revokeInvite, transferOwnership } from "@/lib/team";
import { asFormState } from "@/lib/ops/errors";
import { consumeAttempt } from "@/lib/throttle";
import { rememberReturnTo } from "@/lib/return-to";
import { ROLES, type Role } from "@/lib/db/schema";
import { t } from "@/lib/i18n";
import type { FormState } from "./auth";

const appUrl = () => process.env.APP_URL || "http://localhost:3000";

/** Moves this browser into another workspace the person belongs to, then starts again from Home. */
export async function switchWorkspace(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user, session } = await requireAuth();
  const ok = await switchSessionWorkspace(user.id, session.id, String(formData.get("workspaceId") ?? ""));
  if (!ok) return { error: t("workspaces.notMember") };
  // The whole shell changes with the workspace (name, colour, counts): re-render it all.
  refresh();
  redirect("/");
}

/** The switcher's menu: move into another workspace and start from Home. */
export async function switchTo(workspaceId: string) {
  const { user, session } = await requireAuth();
  if (!(await switchSessionWorkspace(user.id, session.id, workspaceId))) throw new Error(t("workspaces.notMember"));
  // The whole shell changes with the workspace (name, colour, counts): re-render it all.
  refresh();
  redirect("/");
}

/**
 * A new team workspace, on Team and paid from the start (each one is its own
 * subscription, 2 seats minimum). Moves this browser into it, then to Members
 * to invite people.
 */
export async function createWorkspace(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user, session } = await requireAuth();
  if (!(await consumeAttempt(`create-workspace:${user.id}`, 10))) return { error: t("errors.tooMany") };
  const res = await asFormState(() =>
    createPaidTeamWorkspace(user, { name: formData.get("name"), color: formData.get("color"), seats: formData.get("seats"), period: formData.get("period") }),
  );
  if ("error" in res) return res;
  await switchSessionWorkspace(user.id, session.id, res.value);
  // The whole shell changes with the workspace (name, colour, counts): re-render it all.
  refresh();
  redirect("/settings/members?created=1");
}

/** Deletes the current team workspace (its owner, typing its name). Moves this browser to the personal workspace. */
export async function deleteCurrentWorkspace(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user, workspace } = await requireWorkspace();
  const res = await asFormState(() => deleteWorkspace(user, workspace.id, String(formData.get("confirm") ?? "")));
  if ("error" in res) return res;
  // The session's workspace is gone: the next request falls back to the personal one.
  refresh();
  redirect("/settings/workspaces?deleted=1");
}

/** Restores a deleted team workspace within 30 days, and moves this browser into it. */
export async function restoreDeletedWorkspace(formData: FormData) {
  const { user, session } = await requireAuth();
  const id = String(formData.get("workspaceId") ?? "");
  const res = await asFormState(() => restoreWorkspace(user, id));
  if ("error" in res) throw new Error(res.error);
  await switchSessionWorkspace(user.id, session.id, id);
  refresh();
  redirect("/");
}

export async function updateWorkspace(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope, workspace } = await requireWorkspace();
  const res = await asFormState(() => renameWorkspace(scope, workspace.role, String(formData.get("name") ?? ""), String(formData.get("color") ?? "")));
  if ("error" in res) return res;
  refresh();
  return { ok: true, notice: t("team.workspaces.saved") };
}

export async function sendInvite(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope, workspace, user } = await requireWorkspace();
  if (!(await consumeAttempt(`invite:${user.id}`, 30))) return { error: t("errors.tooMany") };
  const email = String(formData.get("email") ?? "");
  const role = String(formData.get("role") ?? "member") as Role;
  if (!ROLES.includes(role)) return { error: t("team.notAllowed") };
  const res = await asFormState(() => inviteMember(scope, workspace.role, email, role, appUrl()));
  if ("error" in res) return res;
  refresh();
  return { ok: true, notice: t("team.members.sent", { email: email.trim().toLowerCase() }) };
}

export async function cancelInvite(formData: FormData) {
  const { scope, workspace } = await requireWorkspace();
  await revokeInvite(scope, workspace.role, String(formData.get("id") ?? ""));
  refresh();
}

/** Returns the toast text when their assigned items were freed (PQA.F6). */
export async function dropMember(formData: FormData): Promise<string | undefined> {
  const { scope, workspace } = await requireWorkspace();
  const userId = String(formData.get("userId") ?? "");
  const name = (await listMembers(workspace.id)).find((m) => m.userId === userId)?.name ?? "";
  const freed = await removeMember(scope, workspace.role, userId);
  refresh();
  return freed > 0 ? t("team.itemsFreed", { name, count: freed }) : undefined;
}

export async function leaveCurrentWorkspace() {
  const { user, workspace } = await requireWorkspace();
  await leaveWorkspace(user.id, workspace.id);
  // The whole shell changes with the workspace (name, colour, counts): re-render it all.
  refresh();
  redirect("/");
}

/** "Sign in" / "Create an account" on an invite: come back to it afterwards. */
export async function signInForInvite(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const to = formData.get("to");
  // Signed in with another account (PQA.F5): sign that one out here first.
  if (to === "switch") {
    await revokeCurrentSession();
    await clearSession();
  }
  if (/^[A-Za-z0-9_-]{20,100}$/.test(token)) await rememberReturnTo(`/invite/${token}`);
  redirect(to === "signup" ? "/signup" : "/login");
}

/**
 * The button on /invite/[token]. Works before the email is confirmed: the link
 * reached the invited inbox, so accepting it confirms the address.
 */
export async function joinWorkspace(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user, session } = await requireSignedIn();
  if (!(await consumeAttempt(`join:${user.id}`, 10))) return { error: t("errors.tooMany") };
  const res = await asFormState(() => acceptInvite(user, String(formData.get("token") ?? "")));
  // No "See plans" here: the person joining can't add seats; the message says to ask the owner.
  if ("error" in res) return { error: res.error };
  await switchSessionWorkspace(user.id, session.id, res.value);
  // The whole shell changes with the workspace (name, colour, counts): re-render it all.
  refresh();
  redirect("/");
}

export async function setMemberRole(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope, workspace } = await requireWorkspace();
  const role = String(formData.get("role") ?? "") as Role;
  if (role !== "admin" && role !== "member") return { error: t("team.notAllowed") };
  const res = await asFormState(() => changeRole(scope, workspace.role, String(formData.get("userId") ?? ""), role));
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

export async function makeOwner(formData: FormData) {
  const { scope, workspace } = await requireWorkspace();
  await transferOwnership(scope, workspace.role, String(formData.get("userId") ?? ""));
  // The shell (Money and Vault in the nav) depends on the role: re-render it all.
  refresh();
}
