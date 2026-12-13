"use server";

import { refresh } from "next/cache";
import { requireWorkspace } from "@/lib/auth";
import { asFormState } from "@/lib/ops/errors";
import * as ops from "@/lib/ops/follow-ups";
import { moveStage } from "@/lib/ops/deals";
import type { CompleteInput, PlanInput } from "@/lib/ops/follow-ups";

// Called from the follow-up sheet with plain values. Each returns { error } for
// a refusal the person can act on, or { ok } with what the screen needs next.

type Result<T = undefined> = Promise<{ error: string } | { ok: true; value: T }>;

export async function scheduleFollowUpAction(dealId: string, input: PlanInput): Result<{ id: string }> {
  const { scope } = await requireWorkspace();
  const res = await asFormState(async () => ({ id: (await ops.scheduleFollowUp(scope, dealId, input)).followUp.id }));
  refresh();
  return res;
}

/** Ticks a planned follow-up done. Returns the project to open when the lead was won. */
export async function completeFollowUpAction(id: string, input: CompleteInput): Result<{ projectId: string | null; next: string | null }> {
  const { scope } = await requireWorkspace();
  const res = await asFormState(async () => {
    const done = await ops.completeFollowUp(scope, id, input);
    return { projectId: done.hint?.project?.id ?? null, next: done.nextFollowUpAt };
  });
  refresh();
  return res;
}

/** A follow-up that wasn't planned (or the one due): logged now, with the next one. */
export async function logFollowUpAction(
  dealId: string,
  input: { outcome?: string | null; feedback?: string | null; channel?: string | null; nextOn?: string | null; stage?: string | null },
): Result<{ next: string | null }> {
  const { scope } = await requireWorkspace();
  const res = await asFormState(async () => {
    const { nextFollowUpAt } = await ops.logFollowUp(scope, dealId, input.feedback ?? "", 0, { outcome: input.outcome, channel: input.channel, nextOn: input.nextOn });
    if (input.stage) await moveStage(scope, dealId, input.stage);
    return { next: nextFollowUpAt };
  });
  refresh();
  return res;
}

export async function rescheduleFollowUpAction(id: string, dueOn: string): Result {
  const { scope } = await requireWorkspace();
  const res = await asFormState(async () => {
    await ops.rescheduleFollowUp(scope, id, dueOn);
    return undefined;
  });
  refresh();
  return res;
}

export async function removeFollowUpAction(id: string): Result {
  const { scope } = await requireWorkspace();
  const res = await asFormState(async () => {
    await ops.removeFollowUp(scope, id);
    return undefined;
  });
  refresh();
  return res;
}
