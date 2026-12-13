"use server";

import { z } from "zod";
import { requireUser, requireWorkspace } from "@/lib/auth";
import { getHome } from "@/lib/data";
import { getMoneySnapshot } from "@/lib/data-money";
import { projectsDueBy } from "@/lib/data-projects";
import { listRenewals } from "@/lib/vault";
import { needsYou } from "@/lib/home";
import { todayISO } from "@/lib/dates";
import { buddyName, cleanBuddyName } from "@/lib/buddy/name";
import { getUserSettings, saveUserSettings } from "@/lib/user-settings";
import { applyOutcome, SCENES, type SceneId, type SceneOutcome } from "@/lib/buddy/scenes";
import { markCommissionCelebrated } from "@/lib/creator-codes";
import { markOffersSeen } from "@/lib/offers";

// The buddy's preferences and memory are the person's own (user_settings, account-level).

export async function setBuddyCalm(on: boolean) {
  const user = await requireUser();
  await saveUserSettings(user.id, { buddyCalm: !!on });
}

/** Names the buddy. An empty name goes back to the default (Oli). Returns the name it now has. */
export async function renameBuddy(name: string) {
  const user = await requireUser();
  const clean = cleanBuddyName(String(name ?? "").slice(0, 200));
  await saveUserSettings(user.id, { buddyName: clean });
  return buddyName(clean);
}

const memoryPatch = z
  .object({
    bestWin: z.number().nonnegative().max(1e12).optional(),
    firstClientAt: z.string().max(40).optional(),
    lastGreetedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    streak: z.number().int().nonnegative().max(10_000).optional(),
  })
  .strict();

export async function rememberBuddy(patch: z.input<typeof memoryPatch>) {
  const user = await requireUser();
  const parsed = memoryPatch.safeParse(patch);
  if (!parsed.success) return;
  const current = await getUserSettings(user.id);
  const memory = { ...current.buddyMemory, ...parsed.data };
  // The best win only ever goes up; the first client is remembered once.
  if (current.buddyMemory.bestWin && parsed.data.bestWin !== undefined) memory.bestWin = Math.max(current.buddyMemory.bestWin, parsed.data.bestWin);
  if (current.buddyMemory.firstClientAt) memory.firstClientAt = current.buddyMemory.firstClientAt;
  await saveUserSettings(user.id, { buddyMemory: memory });
}

/**
 * What the buddy may nudge you about: things due today or late, from the same
 * list as Home's "Needs you now" (same scoped queries, so the same roles apply).
 */
export async function buddyNudges(): Promise<{ key: string; title: string; days: number; href: string }[]> {
  const { scope } = await requireWorkspace();
  const today = todayISO();
  const [home, money, renewals, projects] = await Promise.all([getHome(scope, today), getMoneySnapshot(scope, today), listRenewals(scope, today), projectsDueBy(scope, today)]);
  return needsYou({ today, tasks: [], followUps: home.followUps, invoices: money.overdue, deadlines: home.deadlines, retainers: money.retainersDue, renewals, projects })
    .filter((n) => n.days <= 0)
    .slice(0, 5)
    .map((n) => ({ key: n.key, title: n.title, days: n.days, href: n.href }));
}

const OUTCOMES: SceneOutcome[] = ["shown", "snooze", "never", "done"];

/**
 * Oli's scene was shown or answered (components/buddy/scene): kept in the
 * person's own settings. A celebration is marked once seen: the access grant
 * for the person, an offer for this workspace.
 */
export async function markSceneAction(id: SceneId, outcome: SceneOutcome, offerId?: string) {
  const { scope } = await requireWorkspace();
  if (!SCENES.some((s) => s.id === id) || !OUTCOMES.includes(outcome)) return;
  if (id === "partner") return markCommissionCelebrated(scope.userId);
  if (id === "offer") return markOffersSeen(scope, offerId ? [String(offerId)] : []);
  const current = await getUserSettings(scope.userId);
  await saveUserSettings(scope.userId, { buddyScenes: applyOutcome(current.buddyScenes ?? {}, id, outcome, new Date()) });
}
