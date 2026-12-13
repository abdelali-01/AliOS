import "server-only";
import { and, desc, eq, ilike, like, lt, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { OpError } from "./ops/errors";

// The admin log (P7.4). Every admin action runs through adminAction(): its log
// entry and the action share one transaction, so neither happens without the
// other. The table is append-only (migration 0017). Changes need a written
// reason (requireReason). Old "workspace.open" entries are from the reason gate
// that P7.8 removed: the console shows counts only, never records.

const { adminAudit } = schema;
type Tx = Parameters<Parameters<Awaited<ReturnType<typeof db>>["transaction"]>[0]>[0];

/** Who acts: a signed-in platform admin, or the operator's command line (id null). */
export type AdminActor = { id: string | null; email: string };
export const CLI_ACTOR: AdminActor = { id: null, email: "cli" };

export type AuditEntry = {
  action: string;
  targetType?: "user" | "workspace";
  targetId?: string;
  reason?: string | null;
  detail?: Record<string, unknown>;
};

/** Logs an admin action and runs it, in one transaction: if either fails, neither happens. */
// scoped: platform admin actions span workspaces by design; every one is logged here
export async function adminAction<T>(actor: AdminActor, entry: AuditEntry, run: (tx: Tx) => Promise<T>): Promise<T> {
  const d = await db("system");
  return d.transaction(async (tx) => {
    await tx.insert(adminAudit).values({
      actorId: actor.id,
      actorEmail: actor.email,
      action: entry.action,
      targetType: entry.targetType ?? null,
      targetId: entry.targetId ?? null,
      reason: entry.reason?.trim() || null,
      detail: entry.detail ?? null,
    });
    return run(tx);
  });
}

const REASON_MIN = 10;

/**
 * The written reason every admin change needs (docs/admin-console.md §6):
 * 10 characters at least, kept to 500, stored in the log entry.
 */
export function requireReason(reason: string) {
  const why = reason.trim();
  if (why.length < REASON_MIN) throw new OpError(`Say why (at least ${REASON_MIN} characters). It goes in the admin log.`);
  return why.slice(0, 500);
}

/**
 * The latest entries, newest first. Optionally about one target, of one kind of
 * action ("workspace", "trial"… matches "workspace.open"), by actor email, and
 * older than `before` (the log's paging cursor).
 */
// scoped: the admin log belongs to the service, read by platform admins only
export async function listAudit({ limit = 100, targetId, action, actor, before }: { limit?: number; targetId?: string; action?: string; actor?: string; before?: Date } = {}) {
  const d = await db("system");
  return d
    .select()
    .from(adminAudit)
    .where(
      and(
        targetId ? eq(adminAudit.targetId, targetId) : undefined,
        action ? like(adminAudit.action, `${action.replace(/[%_]/g, "")}.%`) : undefined,
        actor ? ilike(adminAudit.actorEmail, `%${actor.replace(/[%_]/g, "")}%`) : undefined,
        before ? lt(adminAudit.createdAt, before) : undefined,
      ),
    )
    .orderBy(desc(adminAudit.createdAt))
    .limit(Math.min(Math.max(limit, 1), 500));
}

/** The kinds of action in the log ("workspace", "admin"…), for its filter. */
// scoped: the admin log belongs to the service, read by platform admins only
export async function auditActionKinds() {
  const d = await db("system");
  const rows = await d.selectDistinct({ kind: sql<string>`split_part(${adminAudit.action}, '.', 1)` }).from(adminAudit);
  return rows.map((r) => r.kind).sort();
}
