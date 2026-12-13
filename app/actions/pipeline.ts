"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { requireManager } from "@/lib/manager";
import { AUDIENCES, IDEA_SOURCES, PROPOSERS, REJECTED, ROTATIONS } from "@/lib/content";
import { updatePiece } from "@/lib/ops/content";
import { updateSignal } from "@/lib/ops/signals";
import { asFormState } from "@/lib/ops/errors";
import type { FormState } from "./auth";

// The content pipeline's controls in the studio. They only show when "Show pipeline data" is on.

const { settings } = schema;

/** Shows or hides what the weekly pipeline stores: rejected ideas, What wins, Ideas log and Signals. */
export async function setShowPipelineData(on: boolean) {
  const { scope } = await requireManager();
  const values = { showPipelineData: on, updatedAt: new Date() };
  const d = await db(scope);
  await d
    .insert(settings)
    .values({ workspaceId: scope.workspaceId, ...values })
    .onConflictDoUpdate({ target: settings.workspaceId, set: values });
  refresh();
}

/** Takes a piece off the board with an optional reason. Returns its status before, for Undo. */
export async function rejectPiece(id: string, reason: string) {
  const { scope } = await requireWorkspace();
  const res = await asFormState(() => updatePiece(scope, id, { status: REJECTED, rejectedReason: reason.trim().slice(0, 500) || null }));
  if ("error" in res) return { error: res.error };
  refresh();
  return { ok: true as const, previous: res.value.status };
}

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters.`)
    .optional()
    .transform((v) => v || null);
const choice = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .union([z.enum(values), z.literal("")])
    .optional()
    .transform((v) => v || null);
const whole = (max: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? Number(v) : null))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= max), `A whole number from 0 to ${max}.`);

const pipelineFields = z.object({
  audience: choice(AUDIENCES),
  rotation: choice(ROTATIONS),
  angle: optional(60),
  hookType: optional(60),
  source: choice(IDEA_SOURCES),
  score: whole(100),
  why: optional(1000),
  proposedBy: choice(PROPOSERS),
  runId: optional(40),
  durationSec: whole(36_000),
});

/** The Pipeline section on a piece's page. */
export async function savePipelineFields(_prev: FormState, formData: FormData): Promise<FormState> {
  // A piece's own fields: record work, open to members.
  const { scope } = await requireWorkspace();
  const parsed = pipelineFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const res = await asFormState(() => updatePiece(scope, String(formData.get("id") ?? ""), parsed.data));
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

/** Marks a signal used in a piece. Returns how it was, for Undo. */
export async function markSignalUsed(id: string, pieceId: string) {
  const { scope } = await requireWorkspace();
  const res = await asFormState(() => updateSignal(scope, id, { status: "used", usedInPieceId: pieceId }));
  if ("error" in res) return { error: res.error };
  refresh();
  return { ok: true as const, before: { status: res.value.status, usedInPieceId: res.value.usedInPieceId } };
}

export async function dismissSignal(id: string) {
  const { scope } = await requireWorkspace();
  const before = await updateSignal(scope, id, { status: "dismissed" });
  refresh();
  return { status: before.status, usedInPieceId: before.usedInPieceId };
}

export async function restoreSignal(id: string, before: { status: string; usedInPieceId: string | null }) {
  const { scope } = await requireWorkspace();
  await updateSignal(scope, id, before);
  refresh();
}
