"use server";

import { refresh } from "next/cache";
import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { getClient, syncClientToDeals } from "@/lib/data-clients";
import type { FormState } from "./auth";

const { clients } = schema;

// Empty form fields become null.
const text = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null));

const clientFields = z.object({
  name: z.string().trim().min(1, "Give the client a name.").max(160),
  contactName: text,
  email: text,
  phone: text,
  whatsapp: text,
  country: text,
  language: z.enum(["fr", "en"]).default("fr"),
  address: text,
  nif: text,
  nis: text,
  rc: text,
  ai: text,
  notes: text,
});

/** Edits a client. Its deals all show the change: they carry a copy of its contact and legal details. */
export async function updateClient(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const client = await getClient(scope, String(formData.get("id") ?? ""));
  if (!client) return { error: "That client no longer exists." };
  const parsed = clientFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form and try again." };

  const d = await db(scope);
  // Two clients can't go by the same name: leads are matched to a client by it.
  const [clash] = await d
    .select({ id: clients.id })
    .from(clients)
    .where(and(eq(clients.workspaceId, scope.workspaceId), ne(clients.id, client.id), sql`lower(${clients.name}) = ${parsed.data.name.toLowerCase()}`))
    .limit(1);
  if (clash) return { error: "Another client already has that name." };

  await d.update(clients).set({ ...parsed.data, updatedAt: new Date() }).where(and(eq(clients.id, client.id), eq(clients.workspaceId, scope.workspaceId)));
  await syncClientToDeals(client.id);
  refresh();
  return { ok: true };
}
