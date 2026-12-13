// The buddy's name: Oli until you choose another (user_settings.buddy_name).
import { t } from "@/lib/i18n";

export const DEFAULT_BUDDY_NAME = t("buddy.defaultName");
export const BUDDY_NAME_MAX = 20;

/** The name to show: the one you chose, or Oli. */
export function buddyName(stored: string | null | undefined) {
  return stored || DEFAULT_BUDDY_NAME;
}

/** A name ready to store: no control characters, single spaces, at most 20 characters. Null means "back to Oli". */
export function cleanBuddyName(input: string): string | null {
  const clean = input.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return null;
  return [...clean].slice(0, BUDDY_NAME_MAX).join("").trim();
}
