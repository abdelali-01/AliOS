import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { verifyPassword } from "./crypto";
import { verifyUserTotp } from "./totp";

/**
 * "Confirm it's you" with a password: also a fresh code when the account has
 * 2FA; the password alone when it doesn't (2FA is optional since 2026-12-06),
 * so someone who skipped it can still reach Security and turn it on.
 * Says which part failed.
 */
// scoped: reads one user's own password hash and 2FA flag; users is an account table
export async function checkSudoCredentials(userId: string, password: string, code: string): Promise<"ok" | "password" | "code"> {
  const d = await db();
  const [row] = await d.select({ hash: schema.users.passwordHash, totp: schema.users.totpEnabled }).from(schema.users).where(eq(schema.users.id, userId));
  if (!row?.hash || !(await verifyPassword(password, row.hash))) return "password";
  if (row.totp && !(await verifyUserTotp(userId, code))) return "code";
  return "ok";
}
