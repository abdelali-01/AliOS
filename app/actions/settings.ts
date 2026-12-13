"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
// Workspace-wide settings (identity, brand, bank, invoicing, signature) are for owners and admins.
import { managerOrError } from "@/lib/manager";
import { logAuthEvent } from "@/lib/auth-events";
import { requireSudo, SUDO_REQUIRED } from "@/lib/sudo";
import { parseAmount } from "@/lib/format";
import { CURRENCIES } from "@/lib/stages";
import { disconnectGoogle } from "@/lib/google";
import { createApiToken, revokeApiToken } from "@/lib/api-tokens";
import { parseScopes } from "@/lib/scopes";
import { undoAiChange } from "@/lib/ai-changes";
import { asFormState } from "@/lib/ops/errors";
import { isLogoImage, isSignatureImage } from "@/lib/blocks";
import { eq } from "drizzle-orm";
import { t } from "@/lib/i18n";
import type { FormState } from "./auth";


const text = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null));

/** A registration or bank number: digits and spaces only, stored as typed. */
const digits = (name: string) =>
  z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^[\d\s]+$/.test(v), `${name} can only contain digits.`)
    .transform((v) => (v ? v : null));

const profileFields = z.object({
  businessName: text,
  legalName: text,
  tagline: text,
  address: text,
  legalStatus: z
    .enum(["", "auto_entrepreneur", "personne_physique", "eurl", "sarl", "spa", "other"])
    .optional()
    .transform((v) => (v ? v : null)),
  nif: digits("The NIF"),
  nis: digits("The NIS"),
  rc: text,
  articleImposition: digits("The article d'imposition"),
  aeCard: text,
  legalIds: text,
  email: text,
  phone: text,
  website: text,
  bankName: text,
  rib: digits("The RIB"),
  ccp: digits("The CCP number"),
  ccpKey: digits("The CCP key"),
  iban: text,
  swift: text,
  paymentDetails: text,
  invoiceFooter: text,
  taxMention: text,
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a brand color."),
});

export async function saveProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const { scope } = ctx;
  const parsed = profileFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = await db(scope);
  await d
    .insert(schema.settings)
    .values({ ...parsed.data, workspaceId: scope.workspaceId })
    .onConflictDoUpdate({
      target: schema.settings.workspaceId,
      set: { ...parsed.data, updatedAt: new Date() },
    });
  // One brand colour (P4.1): the app's accent follows what the documents use.
  await d.update(schema.workspaces).set({ color: parsed.data.brandColor.toLowerCase() }).where(eq(schema.workspaces.id, scope.workspaceId));
  refresh();
  return { ok: true };
}

const rate = z.string().transform((v, ctx) => {
  const n = parseAmount(v);
  if (n === null || Number.isNaN(n) || n <= 0) {
    ctx.addIssue({ code: "custom", message: "Exchange rates must be positive numbers." });
    return z.NEVER;
  }
  return n;
});

const moneyFields = z.object({
  baseCurrency: z.enum(CURRENCIES),
  invoicePrefix: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{1,8}$/, "Use 1 to 8 letters or digits for the invoice prefix."),
  rateEUR: rate,
  rateUSD: rate,
});

export async function saveMoneySettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const { scope } = ctx;
  const parsed = moneyFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { baseCurrency, invoicePrefix, rateEUR, rateUSD } = parsed.data;
  const values = {
    baseCurrency,
    invoicePrefix: invoicePrefix.toUpperCase(),
    rates: { DZD: 1, EUR: rateEUR, USD: rateUSD },
  };
  const d = await db(scope);
  await d
    .insert(schema.settings)
    .values({ ...values, workspaceId: scope.workspaceId })
    .onConflictDoUpdate({ target: schema.settings.workspaceId, set: { ...values, updatedAt: new Date() } });
  refresh();
  return { ok: true };
}

export async function disconnectGoogleCalendar() {
  const { scope } = await requireWorkspace();
  await disconnectGoogle(scope);
  refresh();
}

export type TokenState = { error?: string; token?: string } | undefined;

/** Creates an MCP access token. The plain token is returned once and never stored. */
export async function createMcpToken(_prev: TokenState, formData: FormData): Promise<TokenState> {
  // A token outlives the browser session, so a moment at an unlocked screen mustn't be enough.
  const auth = await requireSudo();
  if (!auth) return { error: SUDO_REQUIRED };
  const { user, scope } = auth;
  const name = String(formData.get("name") ?? "").trim().slice(0, 60);
  if (!name) return { error: "Name the token, like “Claude Desktop on my laptop”." };
  const token = await createApiToken(scope, name, parseScopes(["read", ...formData.getAll("scope").map(String)]));
  await logAuthEvent(user.id, "token_created", { name });
  refresh();
  return { token };
}

/** Undo for one change an assistant made, from Settings → AI connections. */
export async function undoAiChangeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const res = await asFormState(() => undoAiChange(scope, String(formData.get("id") ?? "")));
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

export async function revokeMcpToken(formData: FormData) {
  const { scope } = await requireWorkspace();
  await revokeApiToken(scope, String(formData.get("id") ?? ""));
  refresh();
}

/** Your signature for documents, drawn or uploaded in Profile. Kept apart from the profile form: it is a large field. */
export async function saveSignature(signature: string): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const { scope } = ctx;
  if (!isSignatureImage(signature)) return { error: "That signature couldn't be read. Draw it again or upload a smaller PNG." };
  const d = await db(scope);
  await d
    .insert(schema.settings)
    .values({ workspaceId: scope.workspaceId, signature })
    .onConflictDoUpdate({ target: schema.settings.workspaceId, set: { signature, updatedAt: new Date() } });
  refresh();
  return { ok: true };
}

/** The workspace's logo (P4.1): shown in the app's switcher and on every PDF. Owners and admins. */
export async function saveLogo(logo: string): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  if (!isLogoImage(logo)) return { error: t("branding.logoBad") };
  const d = await db(ctx.scope);
  await d
    .insert(schema.settings)
    .values({ workspaceId: ctx.scope.workspaceId, logo })
    .onConflictDoUpdate({ target: schema.settings.workspaceId, set: { logo, updatedAt: new Date() } });
  refresh();
  return { ok: true, notice: t("branding.logoSaved") };
}

export async function removeLogo(): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const d = await db(ctx.scope);
  await d.update(schema.settings).set({ logo: null, updatedAt: new Date() }).where(eq(schema.settings.workspaceId, ctx.scope.workspaceId));
  refresh();
  return { ok: true };
}

/** Removes the saved signature. Documents you already signed keep their copy. */
export async function removeSignature(): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const { scope } = ctx;
  const d = await db(scope);
  await d
    .insert(schema.settings)
    .values({ workspaceId: scope.workspaceId, signature: null })
    .onConflictDoUpdate({ target: schema.settings.workspaceId, set: { signature: null, updatedAt: new Date() } });
  refresh();
  return { ok: true };
}
