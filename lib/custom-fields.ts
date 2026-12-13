import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "./db";
import type { TenantScope } from "./scope";
import type { CustomValues } from "./db/schema";
import { OpError } from "./ops/errors";
import { CUSTOM_ENTITIES, CUSTOM_KINDS, parseCustomValue, type CustomEntity, type CustomField, type CustomKind } from "./custom-values";

// Custom fields (P4.4): a workspace adds its own text, number, date and select
// fields to clients and projects. Definitions are rows in custom_fields; each
// record keeps its values in its `custom` column, keyed by field id. Editing
// fields is for owners and admins (the actions check); filling them in is for
// anyone who can edit the record.

const { customFields, clients, projects } = schema;
const TABLE = { client: clients, project: projects } as const;

type Row = typeof customFields.$inferSelect;
const toField = (r: Row): CustomField => ({ id: r.id, entity: r.entity as CustomEntity, label: r.label, kind: r.kind as CustomKind, options: r.options, inList: r.inList });

const isEntity = (v: string): v is CustomEntity => (CUSTOM_ENTITIES as readonly string[]).includes(v);

/** The workspace's fields, in order; all of them, or those of clients or projects. */
export async function listCustomFields(scope: TenantScope, entity?: CustomEntity): Promise<CustomField[]> {
  const d = await db(scope);
  const rows = await d
    .select()
    .from(customFields)
    .where(and(eq(customFields.workspaceId, scope.workspaceId), entity ? eq(customFields.entity, entity) : undefined))
    .orderBy(asc(customFields.position), asc(customFields.createdAt));
  return rows.map(toField);
}

async function ownedField(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new OpError("That field no longer exists.");
  const d = await db(scope);
  const [row] = await d.select().from(customFields).where(and(eq(customFields.id, id), eq(customFields.workspaceId, scope.workspaceId)));
  if (!row) throw new OpError("That field no longer exists.");
  return row;
}

function cleanLabel(label: string) {
  const v = label.trim().replace(/\s+/g, " ");
  if (!v) throw new OpError("Name the field.");
  if (v.length > 40) throw new OpError("Keep field names to 40 characters.");
  return v;
}

/** Select choices: trimmed, no empties or repeats, 1 to 30 of them. */
function cleanOptions(options: string[]) {
  const out: string[] = [];
  for (const o of options.map((x) => x.trim().replace(/\s+/g, " ")).filter(Boolean)) {
    if (o.length > 60) throw new OpError("Keep each choice to 60 characters.");
    if (!out.some((x) => x.toLowerCase() === o.toLowerCase())) out.push(o);
  }
  if (!out.length) throw new OpError("Give a select field at least one choice.");
  if (out.length > 30) throw new OpError("A select field takes up to 30 choices.");
  return out;
}

export async function addCustomField(scope: TenantScope, input: { entity: string; label: string; kind: string; options?: string[]; inList?: boolean }) {
  if (!isEntity(input.entity)) throw new OpError("Fields go on clients or projects.");
  if (!(CUSTOM_KINDS as readonly string[]).includes(input.kind)) throw new OpError("Pick text, number, date or select.");
  const label = cleanLabel(input.label);
  const existing = await listCustomFields(scope, input.entity);
  if (existing.some((f) => f.label.toLowerCase() === label.toLowerCase())) throw new OpError(`There's already a field called “${label}”.`);
  if (existing.length >= 30) throw new OpError("Clients and projects take up to 30 fields each.");
  const d = await db(scope);
  const [row] = await d
    .insert(customFields)
    .values({
      workspaceId: scope.workspaceId,
      entity: input.entity,
      label,
      kind: input.kind,
      options: input.kind === "select" ? cleanOptions(input.options ?? []) : [],
      inList: input.inList ?? true,
      position: existing.length,
    })
    .returning();
  return toField(row);
}

/** Renames a field, changes a select's choices, or whether it shows in the list. Its kind never changes. */
export async function updateCustomField(scope: TenantScope, id: string, patch: { label?: string; options?: string[]; inList?: boolean }) {
  const row = await ownedField(scope, id);
  const set: Partial<Row> = {};
  if (patch.label !== undefined) {
    const label = cleanLabel(patch.label);
    const siblings = await listCustomFields(scope, row.entity as CustomEntity);
    if (siblings.some((f) => f.id !== id && f.label.toLowerCase() === label.toLowerCase())) throw new OpError(`There's already a field called “${label}”.`);
    set.label = label;
  }
  if (patch.options !== undefined) {
    if (row.kind !== "select") throw new OpError("Only select fields have choices.");
    set.options = cleanOptions(patch.options);
  }
  if (patch.inList !== undefined) set.inList = patch.inList;
  if (!Object.keys(set).length) return;
  const d = await db(scope);
  await d.update(customFields).set(set).where(and(eq(customFields.id, row.id), eq(customFields.workspaceId, scope.workspaceId)));
  // A choice taken away is cleared from the records that had it.
  if (set.options) {
    const table = TABLE[row.entity as CustomEntity];
    const gone = row.options.filter((o) => !set.options!.includes(o));
    for (const o of gone) {
      await d
        .update(table)
        .set({ custom: sql`${table.custom} - ${row.id}::text` })
        .where(and(eq(table.workspaceId, scope.workspaceId), sql`${table.custom} ->> ${row.id}::text = ${o}`));
    }
  }
}

/** Moves a field one place earlier (-1) or later (1) among its entity's fields. */
export async function shiftCustomField(scope: TenantScope, id: string, direction: -1 | 1) {
  const row = await ownedField(scope, id);
  const all = await listCustomFields(scope, row.entity as CustomEntity);
  const i = all.findIndex((f) => f.id === id);
  const other = all[i + direction];
  if (!other) return;
  const d = await db(scope);
  // Positions are rewritten in list order, so ties from older rows can't stall a move.
  const order = all.map((f) => f.id);
  [order[i], order[i + direction]] = [order[i + direction], order[i]];
  await d.transaction(async (tx) => {
    for (const [position, fid] of order.entries()) {
      await tx.update(customFields).set({ position }).where(and(eq(customFields.id, fid), eq(customFields.workspaceId, scope.workspaceId)));
    }
  });
}

/** Deletes a field and its value on every record. */
export async function removeCustomField(scope: TenantScope, id: string) {
  const row = await ownedField(scope, id);
  const table = TABLE[row.entity as CustomEntity];
  const d = await db(scope);
  await d.transaction(async (tx) => {
    await tx.update(table).set({ custom: sql`${table.custom} - ${row.id}::text` }).where(eq(table.workspaceId, scope.workspaceId));
    await tx.delete(customFields).where(and(eq(customFields.id, row.id), eq(customFields.workspaceId, scope.workspaceId)));
  });
  return toField(row);
}

/**
 * Saves a client's or project's custom values from raw form input (field id →
 * text typed). Fields not in `input` keep their value; an empty input clears it.
 */
export async function setCustomValues(scope: TenantScope, entity: CustomEntity, recordId: string, input: Record<string, string>) {
  if (!isEntity(entity)) throw new OpError("Fields go on clients or projects.");
  const table = TABLE[entity];
  if (!/^[0-9a-f-]{36}$/i.test(recordId)) throw new OpError(`That ${entity} no longer exists.`);
  const d = await db(scope);
  const [record] = await d.select({ custom: table.custom }).from(table).where(and(eq(table.id, recordId), eq(table.workspaceId, scope.workspaceId)));
  if (!record) throw new OpError(`That ${entity} no longer exists.`);
  const fields = await listCustomFields(scope, entity);
  const next: CustomValues = {};
  // Keep only values of fields that still exist.
  for (const f of fields) if (record.custom[f.id] !== undefined) next[f.id] = record.custom[f.id];
  for (const [id, raw] of Object.entries(input)) {
    const field = fields.find((f) => f.id === id);
    if (!field) continue;
    const value = parseCustomValue(field, raw);
    if (value === null) delete next[id];
    else next[id] = value;
  }
  await d.update(table).set({ custom: next, updatedAt: new Date() }).where(and(eq(table.id, recordId), eq(table.workspaceId, scope.workspaceId)));
  return next;
}
