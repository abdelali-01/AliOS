"use server";

import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { cleanContext, FEEDBACK_KINDS, FEEDBACK_RULES, sendFeedback, type SendResult } from "@/lib/feedback";

// Feedback from Oli's card or the profile menu (components/feedback). Re-checks
// the session; saving is collect-only (lib/feedback.ts).

const Input = z.object({
  kind: z.enum(FEEDBACK_KINDS),
  score: z.number().int().min(1).max(5).nullable(),
  body: z.string().max(FEEDBACK_RULES.maxBody).nullable(),
  source: z.enum(["oli", "menu"]),
  context: z.unknown(),
});

export async function sendFeedbackAction(raw: unknown): Promise<SendResult> {
  const { scope } = await requireWorkspace();
  const parsed = Input.safeParse(raw);
  if (!parsed.success) {
    const long = parsed.error.issues.some((i) => i.path[0] === "body" && i.code === "too_big");
    return { ok: false, error: long ? "tooLong" : "empty" };
  }
  const { kind, score, body, source, context } = parsed.data;
  return sendFeedback(scope, { kind, score, body, source, context: cleanContext(context) });
}
