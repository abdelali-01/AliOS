"use server";

import { refresh } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { db, schema } from "@/lib/db";
import { requireAuth, requireWorkspace, requireUser } from "@/lib/auth";
import { decrypt, encrypt } from "@/lib/crypto";
import { getDeal } from "@/lib/data";
import { lockVaultSession, unlockVaultSession } from "@/lib/sessions";
import { verifyUserTotp } from "@/lib/totp";
import { clearFailures, consumeAttempt } from "@/lib/throttle";
import { authenticationOptions, verifyPasskey } from "@/lib/webauthn";
import { getVaultItem, logVault, VAULT_KINDS, VAULT_UNLOCK_MINUTES, vaultUnlockedFor } from "@/lib/vault";
import type { FormState } from "./auth";
import type { PasskeyResult } from "./passkeys";

const { vaultItems } = schema;

/** Unlocking needs a fresh code from the authenticator app. Five wrong codes lock it for five minutes. */
export async function unlockVault(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user, scope, session } = await requireWorkspace();
  const key = `vault:${user.id}`;
  if (!(await consumeAttempt(key))) {
    return { error: "Too many wrong codes. Wait 5 minutes and try again." };
  }
  const code = String(formData.get("code") ?? "").replace(/\s/g, "");
  if (!(await verifyUserTotp(user.id, code))) {
    return { error: "That code didn't match. Try the newest code in your app." };
  }
  await clearFailures(key);
  await unlockVaultSession(session.id, VAULT_UNLOCK_MINUTES);
  await logVault(scope, null, "Vault", "unlock");
  refresh();
  return { ok: true };
}

export async function vaultPasskeyOptions() {
  const user = await requireUser();
  return authenticationOptions(user.id);
}

/** A passkey unlocks the vault like a code does, and shares its five-attempt limit. */
export async function unlockVaultWithPasskey(response: AuthenticationResponseJSON): Promise<PasskeyResult> {
  const { user, scope, session } = await requireWorkspace();
  const key = `vault:${user.id}`;
  if (!(await consumeAttempt(key))) return { error: "Too many attempts. Wait 5 minutes and try again." };
  if ((await verifyPasskey(response, user.id)) !== user.id) {
    return { error: "That passkey didn't work. Try again, or use a code from your app." };
  }
  await clearFailures(key);
  await unlockVaultSession(session.id, VAULT_UNLOCK_MINUTES);
  await logVault(scope, null, "Vault", "unlock");
  refresh();
  return { ok: true };
}

export async function lockVault() {
  const { session } = await requireAuth();
  await lockVaultSession(session.id);
  refresh();
}

async function requireUnlocked() {
  const { user, scope } = await requireWorkspace();
  if (!(await vaultUnlockedFor())) throw new Error("The vault is locked. Unlock it with your passkey or 2FA code.");
  return { user, scope };
}

const text = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null));

const itemFields = z.object({
  label: z.string().trim().min(1, "Name it, like “Hostinger cPanel”."),
  kind: z.enum(VAULT_KINDS).default("Other"),
  url: text.refine((v) => !v || /^https?:\/\//i.test(v), "The login URL must start with https:// or http://."),
  username: text,
  dealId: z.string().optional().transform((v) => (v ? v : null)),
  renewsOn: z
    .string()
    .optional()
    .transform((v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)),
  notes: text,
});

export async function saveVaultItem(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = itemFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { notes, ...fields } = parsed.data;
  if (fields.dealId && !(await getDeal(scope, fields.dealId))) return { error: "That project no longer exists." };
  const secret = String(formData.get("secret") ?? "");
  const id = String(formData.get("id") ?? "");
  const d = await db(scope);

  if (id) {
    // Changing an existing credential needs the vault unlocked.
    if (!(await vaultUnlockedFor())) return { error: "Unlock the vault to edit credentials." };
    const item = await getVaultItem(scope, id);
    if (!item) return { error: "Credential not found." };
    await d
      .update(vaultItems)
      .set({
        ...fields,
        // A blank secret field keeps the current one.
        ...(secret ? { secret: encrypt(secret) } : {}),
        // No notes field (the dialog was still loading them) keeps the current notes.
        ...(formData.has("notes") ? { notes: notes ? encrypt(notes) : null } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(vaultItems.id, id), eq(vaultItems.workspaceId, scope.workspaceId)));
    await logVault(scope, id, fields.label, "update");
  } else {
    if (!secret) return { error: "Enter the password or key to store." };
    const [created] = await d
      .insert(vaultItems)
      .values({ ...fields, workspaceId: scope.workspaceId, ownerId: scope.userId, secret: encrypt(secret), notes: notes ? encrypt(notes) : null })
      .returning({ id: vaultItems.id });
    await logVault(scope, created.id, fields.label, "create");
  }
  refresh();
  return { ok: true };
}

/** Returns the decrypted secret (and notes) and records who looked. */
export async function revealVaultItem(id: string, purpose: "reveal" | "copy" = "reveal") {
  const { scope } = await requireUnlocked();
  const item = await getVaultItem(scope, id);
  if (!item) throw new Error("Credential not found.");
  const d = await db(scope);
  await d.update(vaultItems).set({ lastRevealedAt: new Date() }).where(and(eq(vaultItems.id, id), eq(vaultItems.workspaceId, scope.workspaceId)));
  await logVault(scope, id, item.label, purpose);
  refresh(); // updates the access log on screen
  return { secret: decrypt(item.secret), notes: item.notes ? decrypt(item.notes) : null };
}

/** Only the notes, for the edit dialog: opening it mustn't send the secret to the browser. */
export async function readVaultNotes(id: string) {
  const { scope } = await requireUnlocked();
  const item = await getVaultItem(scope, id);
  if (!item) throw new Error("Credential not found.");
  await logVault(scope, id, item.label, "reveal");
  return item.notes ? decrypt(item.notes) : null;
}

export async function deleteVaultItem(formData: FormData) {
  const { scope } = await requireUnlocked();
  const item = await getVaultItem(scope, String(formData.get("id") ?? ""));
  if (!item) return;
  const d = await db(scope);
  await d.delete(vaultItems).where(and(eq(vaultItems.id, item.id), eq(vaultItems.workspaceId, scope.workspaceId)));
  await logVault(scope, null, item.label, "delete");
  refresh();
}
