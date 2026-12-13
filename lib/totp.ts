import "server-only";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { verify } from "otplib";
import { decrypt } from "./crypto";
import { db, schema } from "./db";

/**
 * The time step `token` belongs to if it's a current 6-digit code for `secret`
 * (±30 s of clock drift), else null. Steps at or before `afterStep` are refused.
 */
export async function verifyTotp(secret: string, token: string, afterStep?: number | null) {
  if (!/^\d{6}$/.test(token)) return null;
  const result = await verify({ secret, token, epochTolerance: 30, afterTimeStep: afterStep ?? undefined });
  return result.valid && "timeStep" in result ? result.timeStep : null;
}

/** Checks a code against the account's 2FA secret and marks it used, so it can't be replayed. */
export async function verifyUserTotp(userId: string, token: string) {
  const d = await db();
  const row = await d.query.users.findFirst({
    where: eq(schema.users.id, userId),
    columns: { totpSecret: true, totpEnabled: true, totpLastStep: true },
  });
  if (!row?.totpEnabled || !row.totpSecret) return false;
  const step = await verifyTotp(decrypt(row.totpSecret), token, row.totpLastStep);
  if (step === null) return false;
  // Only one request can claim this step, even when two arrive at once.
  const claimed = await d
    .update(schema.users)
    .set({ totpLastStep: step })
    .where(and(eq(schema.users.id, userId), or(isNull(schema.users.totpLastStep), lt(schema.users.totpLastStep, step))))
    .returning({ id: schema.users.id });
  return claimed.length > 0;
}
