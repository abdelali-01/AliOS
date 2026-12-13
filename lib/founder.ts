import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { parseFounderWindow, type FounderWindow } from "./founder-rules";
import { adminAction, type AdminActor } from "./admin-audit";
import { OpError } from "./ops/errors";
import { PLANS } from "./plans";
import { t } from "./i18n";

export * from "./founder-rules";

type Tx = Parameters<Parameters<Awaited<ReturnType<typeof db>>["transaction"]>[0]>[0];

/**
 * The founder window as set in the admin console (platform_settings "founder"),
 * or the default: 31 Dec 2026, Solo 700, Pro 1,500. Pass the transaction when
 * inside one: the embedded database has a single connection.
 */
// scoped: the service's own settings
export async function founderWindow(tx?: Tx): Promise<FounderWindow> {
  const d = tx ?? (await db("system"));
  const [row] = await d.select({ value: schema.platformSettings.value }).from(schema.platformSettings).where(eq(schema.platformSettings.key, "founder"));
  return parseFounderWindow(row?.value);
}

/**
 * Changes the founder window (admin C4, logged as founder.settings): the last
 * day (it ends at 23:59:59 Algiers time that day) and the monthly price of
 * Solo and Pro. A price at or above the list price would be no founder price.
 */
export async function setFounderWindow(actor: AdminActor, input: { endsOn: string; solo: number; pro: number }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.endsOn) || Number.isNaN(new Date(`${input.endsOn}T00:00:00Z`).getTime())) throw new OpError(t("admin.founder.errors.date"));
  for (const plan of ["solo", "pro"] as const) {
    const n = input[plan];
    if (!Number.isInteger(n) || n < 1 || n >= PLANS[plan].price.month) throw new OpError(t("admin.founder.errors.price", { plan: PLANS[plan].name, list: PLANS[plan].price.month }));
  }
  const value = { endsAt: new Date(`${input.endsOn}T23:59:59+01:00`).toISOString(), prices: { solo: input.solo, pro: input.pro } };
  await adminAction(actor, { action: "founder.settings", detail: value }, (tx) =>
    tx
      .insert(schema.platformSettings)
      .values({ key: "founder", value })
      .onConflictDoUpdate({ target: schema.platformSettings.key, set: { value, updatedAt: new Date() } }),
  );
}
