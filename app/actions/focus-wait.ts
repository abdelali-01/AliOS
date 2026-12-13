"use server";

import { requireWorkspace } from "@/lib/auth";
import * as ops from "@/lib/ops/focus-wait";

// Focus mode's side of a wait. Nothing else shows it, so no refresh: focus mode polls.

/** Waiting on a chat by hand (no hooks there). */
export async function startManualWait() {
  const { scope } = await requireWorkspace();
  await ops.startWait(scope, "manual");
}

/** Back to work: the wait is over. */
export async function endCurrentWait() {
  const { scope } = await requireWorkspace();
  await ops.endWait(scope);
}

export async function answerWaitCard(waitId: string, index: number, answer: string) {
  const { scope } = await requireWorkspace();
  if (!/^[0-9a-f-]{36}$/i.test(waitId) || !Number.isInteger(index) || typeof answer !== "string") return;
  await ops.answerWaitCard(scope, waitId, index, answer);
}
