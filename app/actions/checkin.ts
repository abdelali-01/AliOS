"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { MOODS } from "@/lib/focus";
import { addIdea } from "./content";
import type { FormState } from "./auth";

const { checkins } = schema;

const text = z
  .string()
  .trim()
  .max(280)
  .optional()
  .transform((v) => v || null);

const fields = z.object({
  energy: z.coerce.number({ message: "Rate your energy from 1 to 5." }).int().min(1, "Rate your energy from 1 to 5.").max(5),
  mood: z
    .enum(MOODS)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  win: text,
  idea: text,
  ideaToContent: z
    .string()
    .optional()
    .transform((v) => v === "on"),
});

/** The end-of-day check-in. Saving again the same day replaces it. */
export async function saveCheckin(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = fields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { energy, mood, win, idea, ideaToContent } = parsed.data;
  const values = { energy, mood: mood ?? null, win, idea };
  const d = await db(scope);
  await d
    .insert(checkins)
    .values({ workspaceId: scope.workspaceId, ownerId: scope.userId, date: todayISO(), ...values })
    .onConflictDoUpdate({ target: [checkins.workspaceId, checkins.ownerId, checkins.date], set: values });

  if (idea && ideaToContent) {
    const data = new FormData();
    data.set("title", idea);
    const res = await addIdea(undefined, data);
    if (res?.error) return { ok: true, warning: `Check-in saved, but the idea wasn't added: ${res.error}` };
  }
  refresh();
  return { ok: true };
}
