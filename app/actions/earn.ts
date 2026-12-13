"use server";

import { refresh } from "next/cache";
import { requireAuth } from "@/lib/auth";
import { checkCodeAvailable, createCreatorCode, setCreatorCodePaused, setCreatorCodeSplit, type CodeCheck } from "@/lib/creator-codes";
import { asFormState } from "@/lib/ops/errors";
import type { FormState } from "./auth";

// A person's own promo codes (Settings → Commissions, 2026-12-06). Account
// level: each action re-checks the session, and lib/creator-codes.ts refuses
// anyone without live access or a code they don't own.

async function done(run: () => Promise<unknown>): Promise<FormState> {
  const res = await asFormState(run);
  if ("error" in res) return { error: res.error };
  refresh();
  return { ok: true };
}

/** Whether a code can be made, as it's typed. */
export async function checkCodeAction(raw: string): Promise<CodeCheck> {
  await requireAuth();
  return checkCodeAvailable(String(raw ?? "").slice(0, 64));
}

export async function createCreatorCodeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireAuth();
  return done(() => createCreatorCode(user.id, { code: String(formData.get("code") ?? ""), discountPct: Number(formData.get("discountPct")) }));
}

export async function setCreatorCodeSplitAction(codeId: string, discountPct: number): Promise<FormState> {
  const { user } = await requireAuth();
  return done(() => setCreatorCodeSplit(user.id, String(codeId), Number(discountPct)));
}

export async function setCreatorCodePausedAction(codeId: string, paused: boolean): Promise<FormState> {
  const { user } = await requireAuth();
  return done(() => setCreatorCodePaused(user.id, String(codeId), Boolean(paused)));
}
