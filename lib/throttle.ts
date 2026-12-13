import "server-only";
import { eq, lt, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { requestInfo } from "./request-info";

// Five attempts per key every five minutes. Stored in the database, so a
// restart doesn't hand out fresh attempts.
const { authThrottle } = schema;
const LIMIT = 5;
const EMAIL_CAP = 50;
const WINDOW_MS = 5 * 60_000;

/** Removes finished counters: random emails would otherwise add rows for good. */
export async function purgeExpiredAttempts() {
  const d = await db();
  await d.delete(authThrottle).where(lt(authThrottle.until, new Date()));
}

/**
 * Counts an attempt before it is checked and says whether it may go ahead.
 * One atomic upsert, so parallel requests can't all slip past the limit.
 */
export async function consumeAttempt(key: string, limit = LIMIT): Promise<boolean> {
  // Now and then, so servers with no cron job stay tidy too.
  if (Math.random() < 0.01) await purgeExpiredAttempts();
  const d = await db();
  const until = new Date(Date.now() + WINDOW_MS);
  const [row] = await d
    .insert(authThrottle)
    .values({ key, count: 1, until })
    .onConflictDoUpdate({
      target: authThrottle.key,
      // An expired window starts counting again from one.
      set: {
        count: sql`case when ${authThrottle.until} > now() then ${authThrottle.count} + 1 else 1 end`,
        until: sql`case when ${authThrottle.until} > now() then ${authThrottle.until} else ${until.toISOString()}::timestamptz end`,
      },
    })
    .returning({ count: authThrottle.count });
  return row.count <= limit;
}

/**
 * For forms open to anyone that name an account. The limit is per address, so a
 * stranger can't lock the owner out just by knowing their email; a higher cap
 * across all addresses still stops guessing from many machines.
 */
export async function consumeEmailAttempt(scope: string, email: string): Promise<boolean> {
  const { ip } = await requestInfo();
  if (!(await consumeAttempt(`${scope}:${email}:${ip ?? "unknown"}`))) return false;
  return consumeAttempt(`${scope}:${email}`, EMAIL_CAP);
}

export async function clearEmailFailures(scope: string, email: string) {
  const { ip } = await requestInfo();
  await clearFailures(`${scope}:${email}:${ip ?? "unknown"}`);
  await clearFailures(`${scope}:${email}`);
}

/** A successful attempt wipes the count. */
export async function clearFailures(key: string) {
  const d = await db();
  await d.delete(authThrottle).where(eq(authThrottle.key, key));
}
