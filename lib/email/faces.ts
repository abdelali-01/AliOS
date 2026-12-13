// Oli's faces in emails: one expression per kind of email (docs/ux-rules.md §22).
// Each is drawn once to public/email/oli-<name>.png (white tile, for the indigo
// band) and oli-<name>-color.png (indigo tile, for the sign-off) by
// scripts/render-email-faces.tsx, from the app's own BuddyFace.

import type { EyeKind, ExtraKind, MouthKind } from "@/components/buddy/buddy-face";

export const EMAIL_FACES = {
  /** The logo face: confirming an address, reminders. */
  smile: { eyes: "open", mouth: "smile", extra: "none" },
  /** Glad to meet you: welcome, invites. */
  hello: { eyes: "happy", mouth: "big", extra: "blush" },
  /** Hands over its eyes: password reset (it never looks at secrets, §19). */
  hands: { eyes: "open", mouth: "tiny", extra: "hands" },
  /** Something to check: a new sign-in method, a read-only workspace, a receipt to redo. */
  worried: { eyes: "open", mouth: "wavy", extra: "puzzled" },
  /** A wink: the founder price. */
  wink: { eyes: "wink", mouth: "smile", extra: "none" },
  /** Stars: a payment went through. */
  stars: { eyes: "stars", mouth: "big", extra: "blush" },
} as const satisfies Record<string, { eyes: EyeKind; mouth: MouthKind; extra: ExtraKind }>;

export type FaceName = keyof typeof EMAIL_FACES;
export type FaceTone = "brand" | "color";
