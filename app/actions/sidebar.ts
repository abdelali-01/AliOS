"use server";

import { requireUser } from "@/lib/auth";
import { cleanSidebarPrefs, type SidebarPrefs } from "@/lib/nav";
import { saveUserSettings } from "@/lib/user-settings";

// A person's own sidebar (user_settings.sidebar): the same in every workspace,
// and nobody else's. It only hides and orders pages; access stays with navFor().

/** Saves what they hid and the order they chose. Returns what was stored. */
export async function saveSidebarPrefs(prefs: SidebarPrefs): Promise<SidebarPrefs> {
  const user = await requireUser();
  const clean = cleanSidebarPrefs(prefs);
  await saveUserSettings(user.id, { sidebar: clean });
  return clean;
}

/** Back to the app's own order, everything shown. */
export async function resetSidebarPrefs() {
  const user = await requireUser();
  await saveUserSettings(user.id, { sidebar: {} });
}
