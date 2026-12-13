import "server-only";
import type { TenantScope } from "../scope";
import * as z from "zod/v4";
import { appUrl } from "../google";
import { stageLabel } from "../stages";
import { getPipeline } from "../pipeline";
import { FILE_LABEL, formatBytes, type FileLabel } from "../files";
import { isReadable } from "../file-text";
import { diff, readRow, recordChange, type EntityKind } from "../ai-changes";
import type { Scope } from "../scopes";
import type { Attachment } from "../db/schema";

/** Who is calling and what the token allows. Every tool is scoped to the owner. */
export type McpContext = { scope: TenantScope; tokenId: string | null; scopes: Scope[]; clientLabel: string };

export const CHARACTER_LIMIT = 25_000;
export const uuid = () => z.string().regex(/^[0-9a-f-]{36}$/i, "Use an id from a list or search tool.");
export const isoDate = () => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
export const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
export const json = <T extends Record<string, unknown>>(value: T) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }], structuredContent: value });
/** Names the workspace's lead stages (P4.3: each workspace has its own). Await once per tool call. */
export async function stageNamer(scope: TenantScope) {
  const stages = await getPipeline(scope);
  return (key: string) => stageLabel(stages, key);
}
/** A full link into AliOS. */
export const link = (path: string) => `${appUrl()}${path}`;

/** "- Cahier des charges.pdf (id): Spec, 2.1 MB, readable" */
export const fileLine = (f: Attachment) =>
  `- ${f.name} (${f.id}): ${FILE_LABEL[f.label as FileLabel] ?? f.label}, ${formatBytes(f.bytes)}${isReadable(f) ? ", readable with alios_read_file" : ""}`;

export const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
export const ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
export const EDIT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
export const REMOVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;

/** Tells the assistant the change can be undone, and where. */
export const UNDO_HINT = "The user can undo it in AliOS → Settings → AI connections.";

type Row = Record<string, unknown>;

/** Records what a tool changed, so it shows (and can be undone) in Settings → AI connections. */
export function auditor(ctx: McpContext, tool: string) {
  const record = (kind: EntityKind, entityId: string, action: "create" | "update" | "delete", summary: string, before: Row | null, after: Row | null) =>
    recordChange(ctx, { tool, entityKind: kind, entityId, action, before, after, summary });
  return {
    created: (kind: EntityKind, row: Row & { id: string }, summary: string) => record(kind, row.id, "create", summary, null, row),
    deleted: (kind: EntityKind, row: Row & { id: string }, summary: string) => record(kind, row.id, "delete", summary, row, null),
    /** Compares the row as it was with how it is now; records only the fields that changed. */
    async updated(kind: EntityKind, id: string, before: Row, summary: string) {
      const now = await readRow(ctx.scope, kind, id);
      if (!now) return;
      const changed = diff(before, now);
      if (Object.keys(changed.after).length) await record(kind, id, "update", summary, changed.before, changed.after);
    },
    /** For a row that may or may not have existed before (a review). */
    async upserted(kind: EntityKind, id: string, before: Row | undefined, summary: string) {
      if (before) return this.updated(kind, id, before, summary);
      const now = await readRow(ctx.scope, kind, id);
      if (now) await record(kind, id, "update", summary, { __created: true }, now);
    },
  };
}
