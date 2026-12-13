import "server-only";
import { sql } from "drizzle-orm";
import { db, schema } from "./db";

/** Adds an entry to a deal's activity log and returns its id. */
// scoped: the entry takes its lead's workspace (subquery); callers checked the lead
/** `actorId`: who did it (P3.7); null when AliOS did it (a rule). */
export async function logActivity(dealId: string, kind: string, body: string, actorId: string | null) {
  const d = await db("system");
  const [row] = await d.insert(schema.activities).values({ workspaceId: sql`(select workspace_id from deals where id = ${dealId})`, dealId, kind, body, actorId }).returning({ id: schema.activities.id });
  return row.id;
}
