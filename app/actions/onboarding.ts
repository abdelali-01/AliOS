"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { managerOrError } from "@/lib/manager";
import { CURRENCIES } from "@/lib/stages";
import { t } from "@/lib/i18n";
import { cleanBuddyName } from "@/lib/buddy/name";
import { getUserSettings, saveUserSettings } from "@/lib/user-settings";
import { markOnboarded, patchOnboarding } from "@/lib/data-onboarding";
import { MAX_FIELDS, TEAM_SIZES, WORK_FIELDS, WORK_KINDS, type ChecklistId, type StepId } from "@/lib/onboarding";

// First-run setup (P8.1). The wizard moves on at once and saves each step in
// the background, so a slow network never holds anyone up; a step that didn't
// save is offered again on the last screen. A person's own answers (name,
// focus rhythm, buddy) are account-level; how the workspace works, its fields
// and its details are the workspace's, for its owners and admins only.

export type StepResult = { ok: true } | { error: string };

const STEPS = ["name", "work", "field", "workspace", "look", "focus"] as const satisfies readonly StepId[];

/** Remembers where they are, so coming back resumes there. */
export async function rememberStep(step: StepId) {
  const user = await requireUser();
  if (!(STEPS as readonly string[]).includes(step)) return;
  await patchOnboarding(user.id, { step });
}

/** Only asked when the account has no name (some Google accounts). */
export async function saveName(name: string): Promise<StepResult> {
  const user = await requireUser();
  const parsed = z.string().trim().min(2).max(80).safeParse(name);
  if (!parsed.success) return { error: t("onboarding.errors.name") };
  const d = await db();
  await d.update(schema.users).set({ name: parsed.data }).where(eq(schema.users.id, user.id));
  return { ok: true };
}

async function saveWorkspaceSettings(patch: Partial<typeof schema.settings.$inferInsert>): Promise<StepResult> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const d = await db(ctx.scope);
  await d
    .insert(schema.settings)
    .values({ ...patch, workspaceId: ctx.scope.workspaceId })
    .onConflictDoUpdate({ target: schema.settings.workspaceId, set: { ...patch, updatedAt: new Date() } });
  return { ok: true };
}

/** Freelancer, agency or something else. A freelancer is a team of one. */
export async function saveWorkKind(kind: string): Promise<StepResult> {
  const parsed = z.enum(WORK_KINDS).safeParse(kind);
  if (!parsed.success) return { error: t("onboarding.errors.generic") };
  return saveWorkspaceSettings({ workKind: parsed.data, ...(parsed.data === "freelancer" ? { teamSize: "solo" } : {}) });
}

const fieldFields = z.object({
  fields: z.array(z.enum(WORK_FIELDS)).min(1).max(MAX_FIELDS),
  other: z.string().trim().max(80).optional(),
  teamSize: z.enum(TEAM_SIZES).nullable().optional(),
});

/** What they do (main field first), their own words for "other", and how many they are. */
export async function saveWorkFields(input: z.input<typeof fieldFields>): Promise<StepResult> {
  const parsed = fieldFields.safeParse(input);
  if (!parsed.success) return { error: t("onboarding.errors.fields") };
  const { fields, other, teamSize } = parsed.data;
  if (fields.includes("other") && !other) return { error: t("onboarding.errors.other") };
  return saveWorkspaceSettings({
    workFields: [...new Set(fields)],
    workFieldOther: fields.includes("other") ? other : null,
    ...(teamSize ? { teamSize } : {}),
  });
}

const workspaceFields = z.object({
  businessName: z.string().trim().min(1).max(120),
  baseCurrency: z.enum(CURRENCIES),
});

export async function saveWorkspace(input: z.input<typeof workspaceFields>): Promise<StepResult> {
  const parsed = workspaceFields.safeParse(input);
  if (!parsed.success) return { error: t("onboarding.errors.businessName") };
  return saveWorkspaceSettings(parsed.data);
}

const rhythmFields = z.object({
  goalMinutes: z.number().int().min(30).max(14 * 60),
  blockMinutes: z.number().int().min(10).max(180),
  weekdaysOnly: z.boolean(),
});

export async function saveRhythm(input: z.input<typeof rhythmFields>): Promise<StepResult> {
  const user = await requireUser();
  const parsed = rhythmFields.safeParse(input);
  if (!parsed.success) return { error: t("onboarding.errors.generic") };
  await saveUserSettings(user.id, {
    focusGoalMinutes: parsed.data.goalMinutes,
    focusBlockMinutes: parsed.data.blockMinutes,
    focusWeekdaysOnly: parsed.data.weekdaysOnly,
  });
  return { ok: true };
}

/** Done: they meet their buddy (and may rename it), then Home with the tour. */
export async function finishOnboarding(buddyName?: string) {
  const user = await requireUser();
  const settings = await getUserSettings(user.id);
  await saveUserSettings(user.id, {
    buddyName: cleanBuddyName(typeof buddyName === "string" ? buddyName.slice(0, 200) : ""),
    ...(settings.buddyMetAt ? {} : { buddyMetAt: new Date() }),
  });
  await markOnboarded(user.id);
  await patchOnboarding(user.id, { step: undefined });
  refresh();
  redirect("/?tour=1");
}

/** "Set up later": Home, with the checklist offering to continue. */
export async function skipOnboarding() {
  const user = await requireUser();
  await patchOnboarding(user.id, { skippedAt: new Date().toISOString() });
  redirect("/");
}

const CHECKLIST_IDS = ["setup", "tour", "profile", "logo", "lead", "client", "focus", "calendar", "claude", "invite"] as const satisfies readonly ChecklistId[];

/** The tour reached its end. */
export async function finishTour() {
  const user = await requireUser();
  await patchOnboarding(user.id, { tourDoneAt: new Date().toISOString(), tourStep: undefined });
}

/** They ended the tour early: it won't start by itself again (the setup card and profile menu still offer it). */
export async function dismissTour(at: string) {
  const user = await requireUser();
  await patchOnboarding(user.id, { tourDismissedAt: new Date().toISOString(), tourStep: typeof at === "string" ? at.slice(0, 40) : undefined });
}

/** The stop they reached, so a reload or another day resumes there. */
export async function saveTourStep(stop: string) {
  const user = await requireUser();
  if (typeof stop !== "string" || stop.length > 40) return;
  await patchOnboarding(user.id, { tourStep: stop });
}

/** Start the tour over (the setup card, the profile menu): it plays from the start even after being ended. */
export async function restartTour() {
  const user = await requireUser();
  await patchOnboarding(user.id, { tourDismissedAt: undefined, tourStep: undefined });
}

/** "Later" on the setup card's next step: it moves on to the one after. */
export async function deferItem(id: string) {
  const user = await requireUser();
  const parsed = z.enum(CHECKLIST_IDS).safeParse(id);
  if (!parsed.success) return;
  const { onboarding } = await getUserSettings(user.id);
  const later = [...(onboarding.later ?? []).filter((x) => x !== parsed.data), parsed.data];
  await patchOnboarding(user.id, { later });
  refresh();
}

export async function dismissChecklist() {
  const user = await requireUser();
  await patchOnboarding(user.id, { checklistDismissedAt: new Date().toISOString() });
  refresh();
}

/** The setup card's last item done: the buddy celebrates once, then it goes. */
export async function celebrateChecklist() {
  const user = await requireUser();
  await patchOnboarding(user.id, { celebratedAt: new Date().toISOString() });
}
