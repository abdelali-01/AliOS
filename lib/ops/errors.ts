import { t } from "@/lib/i18n";

/**
 * A refusal the person can act on ("That lead no longer exists."). Ops throw it;
 * form actions turn it into { error }, and MCP tools into a tool error.
 */
export class OpError extends Error {
  readonly name = "OpError";
}

export const isOpError = (e: unknown): e is OpError => e instanceof OpError;

/**
 * A write refused because the workspace is locked (P5.8): the database runs a
 * locked workspace's queries read-only (Postgres error 25006), however they're
 * wrapped on the way up.
 */
export function isLockedWrite(e: unknown): boolean {
  for (let x: unknown = e, depth = 0; x && typeof x === "object" && depth < 5; x = (x as { cause?: unknown }).cause, depth++) {
    if ((x as { code?: unknown }).code === "25006") return true;
  }
  return false;
}

/** What a person sees when they try to change something in a locked workspace. */
export const lockedMessage = () => t("standing.lockedAction");

/** Runs an op for a form action: its refusal becomes the form's error. A plan limit (P5.9) or a locked workspace (P5.8) also asks for the upgrade link. */
export async function asFormState<T>(run: () => Promise<T>): Promise<{ error: string; upgrade?: true } | { ok: true; value: T }> {
  try {
    return { ok: true, value: await run() };
  } catch (e) {
    if (isOpError(e)) return "upgrade" in e && e.upgrade === true ? { error: e.message, upgrade: true } : { error: e.message };
    if (isLockedWrite(e)) return { error: lockedMessage(), upgrade: true };
    throw e;
  }
}
