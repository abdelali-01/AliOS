import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import type { UserSettings } from "./db/schema";

const { userSettings } = schema;

/** A person's own preferences before they've saved any (the column defaults). */
export const DEFAULT_USER_SETTINGS: Omit<UserSettings, "userId" | "updatedAt"> = {
  googleRefreshToken: null,
  googleEmail: null,
  googleCalendarId: "primary",
  focusGoalMinutes: 240,
  focusWeekdaysOnly: true,
  focusBlockMinutes: 50,
  language: "en",
  theme: null,
  buddyMetAt: null,
  buddyCalm: false,
  buddyMemory: {},
  buddyName: null,
  buddyScenes: {},
  onboarding: {},
  sidebar: {},
  reminderEmailsOffAt: null,
};

/** The same in every workspace the person is in (docs/tenancy.md). */
export async function getUserSettings(userId: string): Promise<UserSettings> {
  const d = await db();
  const row = await d.query.userSettings.findFirst({ where: eq(userSettings.userId, userId) });
  return row ?? { ...DEFAULT_USER_SETTINGS, userId, updatedAt: new Date() };
}

export async function saveUserSettings(userId: string, patch: Partial<Omit<UserSettings, "userId" | "updatedAt">>) {
  const d = await db();
  await d
    .insert(userSettings)
    .values({ ...patch, userId })
    .onConflictDoUpdate({ target: userSettings.userId, set: { ...patch, updatedAt: new Date() } });
}

/** The buddy's settings for this person; the first call is the day you met. */
export async function meetBuddy(userId: string) {
  const s = await getUserSettings(userId);
  if (s.buddyMetAt) return { metAt: s.buddyMetAt.toISOString(), calm: s.buddyCalm, memory: s.buddyMemory, name: s.buddyName };
  const metAt = new Date();
  await saveUserSettings(userId, { buddyMetAt: metAt });
  return { metAt: metAt.toISOString(), calm: s.buddyCalm, memory: s.buddyMemory, name: s.buddyName };
}
