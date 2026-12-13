"use client";

export const UPGRADE_EVENT = "alios:upgrade";

/**
 * Opens the upgrade dialog (P5.9, components/billing/upgrade-dialog.tsx), with
 * the refusal that brought it up ("Solo has room for 3 open projects…"). Every
 * limit in the app ends here: forms, toasts, the files panel.
 */
export function openUpgrade(reason?: string) {
  window.dispatchEvent(new CustomEvent(UPGRADE_EVENT, { detail: reason }));
}
