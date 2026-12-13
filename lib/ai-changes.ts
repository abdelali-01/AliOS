import "server-only";
import type { TenantScope } from "./scope";
import { and, desc, eq, getTableColumns, type InferSelectModel } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { db, schema } from "./db";
import { getMeeting, deleteActivity, deleteDecision, deleteMeeting, restoreDecision, restoreMeeting } from "./ops/deals";
import { removeFollowUp } from "./ops/follow-ups";
import { deleteTask, restoreTask } from "./ops/tasks";
import { deleteGoal, restoreGoal } from "./ops/plan";
import { deleteTimeEntry, restoreTimeEntry } from "./ops/time";
import { deleteProjectActivity } from "./ops/projects";
import { saveDocumentVersion } from "./ops/documents";
import { changeStatus, enterStage } from "./project-process";
import { keepWonProject } from "./projects";
import { logActivity } from "./activity";
import { OpError } from "./ops/errors";
import type { Decision, Goal, Meeting, Task, TimeEntry } from "./db/schema";
import type { ProjectStatus } from "./projects";

/*
 * The record of what assistants changed over MCP, and how each change is undone.
 * An update stores only the fields that changed, before and after; undo puts
 * the "before" back unless the record changed again since.
 */

const { aiChanges } = schema;

export const ENTITY_KINDS = [
  "task",
  "meeting",
  "decision",
  "goal",
  "review",
  "time_entry",
  "lead",
  "lead_note",
  "follow_up",
  "project",
  "project_note",
  "document",
  "content",
  "signal",
  "what_wins",
] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

/** A table with id and workspace_id columns. Typed loosely: undo works on any of them. */
type OwnedTable = PgTable & { id: AnyPgColumn; workspaceId: AnyPgColumn };

/** Tables whose rows carry their owner, so a plain id + owner lookup finds them. */
const OWNED = {
  task: schema.tasks,
  decision: schema.decisions,
  goal: schema.goals,
  review: schema.reviews,
  time_entry: schema.timeEntries,
  lead: schema.deals,
  follow_up: schema.followUps,
  project: schema.projects,
  document: schema.documents,
  content: schema.contentPieces,
  signal: schema.contentSignals,
  what_wins: schema.contentWinsSnapshots,
} as unknown as Partial<Record<EntityKind, OwnedTable>>;

const TABLE = {
  ...OWNED,
  meeting: schema.meetings,
  lead_note: schema.activities,
  project_note: schema.projectActivity,
} as unknown as Record<EntityKind, PgTable & { id: AnyPgColumn }>;

type Row = Record<string, unknown>;

/** The current row, if the owner has it. */
export async function readRow(scope: TenantScope, kind: EntityKind, id: string): Promise<Row | undefined> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const d = await db(scope);
  if (kind === "meeting") return getMeeting(scope, id);
  const table = OWNED[kind];
  if (!table) return undefined;
  const [row] = await d.select().from(table).where(and(eq(table.id, id), eq(table.workspaceId, scope.workspaceId)));
  return row as Row | undefined;
}

const IGNORED = new Set(["updatedAt", "lastUsedAt"]);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The fields that differ between two versions of a row: { before, after }. */
export function diff(before: Row, after: Row) {
  const b: Row = {};
  const a: Row = {};
  for (const key of Object.keys(after)) {
    if (IGNORED.has(key) || same(before[key], after[key])) continue;
    b[key] = before[key];
    a[key] = after[key];
  }
  return { before: b, after: a };
}

/** JSON turned timestamps into strings; puts them back as dates for the table's timestamp columns. */
function revive<T extends Row>(table: PgTable, values: Row): T {
  const out: Row = { ...values };
  for (const [key, col] of Object.entries(getTableColumns(table))) {
    if (col.columnType === "PgTimestamp" && typeof out[key] === "string") out[key] = new Date(out[key] as string);
  }
  return out as T;
}

export type ChangeInput = {
  tool: string;
  entityKind: EntityKind;
  entityId: string | null;
  action: "create" | "update" | "delete";
  before?: Row | null;
  after?: Row | null;
  summary: string;
};

export async function recordChange(ctx: { scope: TenantScope; tokenId: string | null; clientLabel: string }, change: ChangeInput) {
  const d = await db(ctx.scope);
  // Round-trip through JSON so dates are stored the way they'll be read back.
  const json = (v: Row | null | undefined) => (v ? (JSON.parse(JSON.stringify(v)) as Row) : null);
  await d.insert(aiChanges).values({
    workspaceId: ctx.scope.workspaceId,
    ownerId: ctx.scope.userId,
    tokenId: ctx.tokenId,
    clientLabel: ctx.clientLabel,
    ...change,
    before: json(change.before),
    after: json(change.after),
  });
}

export async function listAiChanges(scope: TenantScope, opts: { clientLabel?: string; limit?: number } = {}) {
  const d = await db(scope);
  return d
    .select()
    .from(aiChanges)
    .where(and(eq(aiChanges.workspaceId, scope.workspaceId), opts.clientLabel ? eq(aiChanges.clientLabel, opts.clientLabel) : undefined))
    .orderBy(desc(aiChanges.createdAt))
    .limit(opts.limit ?? 100);
}

/** Can this change be undone at all? (Whether it still applies is checked on undo.) */
export function isUndoable(c: { action: string; entityKind: string; entityId: string | null; undoneAt: Date | null }) {
  return !c.undoneAt && !!c.entityId && (ENTITY_KINDS as readonly string[]).includes(c.entityKind);
}

/** Reverses one change. Throws an OpError the person can read when it can't. */
export async function undoAiChange(scope: TenantScope, changeId: string) {
  const d = await db(scope);
  const change = await d.query.aiChanges.findFirst({ where: and(eq(aiChanges.id, changeId), eq(aiChanges.workspaceId, scope.workspaceId)) });
  if (!change) throw new OpError("That change isn't in your history.");
  if (change.undoneAt) throw new OpError("That change was already undone.");
  if (!isUndoable(change)) throw new OpError("That change can't be undone from here.");
  const kind = change.entityKind as EntityKind;
  const id = change.entityId!;
  const table = TABLE[kind];

  if (change.action === "create") {
    const gone =
      kind === "task" ? await deleteTask(scope, id)
      : kind === "meeting" ? await deleteMeeting(scope, id)
      : kind === "decision" ? await deleteDecision(scope, id)
      : kind === "goal" ? await deleteGoal(scope, id)
      : kind === "time_entry" ? await deleteTimeEntry(scope, id)
      : kind === "lead_note" ? await deleteActivity(scope, id)
      // Through the op, so the lead's next follow-up date follows.
      : kind === "follow_up" ? await removeFollowUp(scope, id).then(() => true, () => false)
      : kind === "project_note" ? await deleteProjectActivity(scope, id)
      : await deleteOwned(scope, kind, id);
    if (!gone) throw new OpError("It's already gone.");
  } else if (change.action === "delete") {
    const snapshot = revive(table, change.before ?? {});
    if (kind === "task") await restoreTask(scope, snapshot as Task);
    else if (kind === "meeting") await restoreMeeting(scope, snapshot as Meeting);
    else if (kind === "decision") await restoreDecision(scope, snapshot as Decision);
    else if (kind === "goal") await restoreGoal(scope, snapshot as Goal);
    else if (kind === "time_entry") await restoreTimeEntry(scope, snapshot as TimeEntry);
    else throw new OpError("That kind of deletion can't be undone.");
  } else {
    await undoUpdate(scope, kind, id, change.before ?? {}, change.after ?? {});
  }

  await d.update(aiChanges).set({ undoneAt: new Date() }).where(and(eq(aiChanges.id, change.id), eq(aiChanges.workspaceId, scope.workspaceId)));
  return change;
}

async function deleteOwned(scope: TenantScope, kind: EntityKind, id: string) {
  const table = OWNED[kind];
  if (!table) return false;
  const d = await db(scope);
  const removed = await d
    .delete(table)
    .where(and(eq(table.id, id), eq(table.workspaceId, scope.workspaceId)))
    .returning();
  return removed.length > 0;
}

async function undoUpdate(scope: TenantScope, kind: EntityKind, id: string, before: Row, after: Row) {
  const current = await readRow(scope, kind, id);
  if (!current) throw new OpError("It no longer exists.");
  // A review that the assistant created (there was none) goes away.
  if (kind === "review" && before.__created) {
    await deleteOwned(scope, kind, id);
    return;
  }
  const keys = Object.keys(before).filter((k) => !k.startsWith("__"));
  const changedSince = keys.filter((k) => !same(JSON.parse(JSON.stringify(current[k] ?? null)), after[k]));
  if (changedSince.length) throw new OpError(`It was changed again since (${changedSince.join(", ")}), so undoing would overwrite that.`);

  const table = TABLE[kind];
  const values = revive(table, Object.fromEntries(keys.map((k) => [k, before[k]])));
  const d = await db(scope);

  if (kind === "document") {
    // A document never goes back in place: the old text becomes the next version.
    const doc = current as InferSelectModel<typeof schema.documents>;
    await saveDocumentVersion(scope, id, { title: (values.title as string) ?? doc.title, content: (values.content as typeof doc.content) ?? doc.content });
    return;
  }
  if (kind === "project") {
    // Stages and status go through the process, so stage dates stay right. No rules fire on undo.
    let project = current as InferSelectModel<typeof schema.projects>;
    if ("currentStageId" in values && values.currentStageId) {
      await enterStage(project, values.currentStageId as string, scope.userId);
      project = { ...project, currentStageId: values.currentStageId as string };
    }
    if ("status" in values) await changeStatus(project, values.status as ProjectStatus, scope.userId);
    return;
  }
  // Tasks, time and expenses may have moved to a won lead's project, so it stays.
  const restored = kind === "lead" ? keepWonProject(values, after) : values;
  await d.update(table).set(restored).where(eq(table.id, id));
  if (kind === "lead" && "stage" in values) await logActivity(id, "stage", "Stage move undone", scope.userId);
}
