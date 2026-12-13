import "server-only";
import { requireWorkspace } from "./auth";
import { t } from "./i18n";

// Members work, managers configure (Ali, 2026-11-26, PQA.F1). Members create,
// edit and delete records. How the workspace itself works (identity and bank,
// signature, templates, processes, rules, work types, pipeline fields, export)
// is for owners and admins. lib/manager.test.ts lists every action that must
// call one of these first.

/** For actions that return a FormState: the workspace context, or the error to return as is. */
export async function managerOrError() {
  const ctx = await requireWorkspace();
  if (ctx.workspace.role !== "owner" && ctx.workspace.role !== "admin") return { error: t("team.notAllowed") };
  return ctx;
}

/** For actions that return nothing: the workspace context, or it throws. */
export async function requireManager() {
  const ctx = await managerOrError();
  if ("error" in ctx) throw new Error(ctx.error);
  return ctx;
}
