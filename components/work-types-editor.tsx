"use client";

import { useState, useTransition } from "react";
import { ArchiveRestore, ArrowDown, ArrowUp, Archive, Pencil, Plus } from "lucide-react";
import { moveWorkType, saveWorkType, setWorkTypeArchived } from "@/app/actions/time";
import { TYPE_COLORS, WORK_TYPE_ROLES, typeColor } from "@/lib/focus";
import type { WorkType } from "@/lib/db/schema";
import { ActionForm, SubmitButton } from "./action-form";
import { Collapsible } from "./ui/collapsible";
import { useToast } from "./ui/toaster";

type Row = Pick<WorkType, "id" | "name" | "color" | "role" | "archived">;

function TypeForm({ type, onDone }: { type?: Row; onDone: () => void }) {
  const prefix = type?.id ?? "new";
  return (
    <ActionForm action={saveWorkType} successText={type ? "Type saved" : "Type added"} onSuccess={onDone} resetOnSuccess={!type} className="space-y-4 rounded-xl border border-line bg-paper p-4">
      {type && <input type="hidden" name="id" value={type.id} />}
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <div>
          <label htmlFor={`${prefix}-name`} className="label">Name</label>
          <input id={`${prefix}-name`} name="name" required maxLength={40} defaultValue={type?.name} placeholder="Deep research" autoComplete="off" className="input" />
        </div>
        <div>
          <label htmlFor={`${prefix}-role`} className="label">Picked automatically for</label>
          <select id={`${prefix}-role`} name="role" defaultValue={type?.role ?? ""} className="input">
            {WORK_TYPE_ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
        </div>
      </div>
      <fieldset>
        <legend className="label">Color</legend>
        <div className="flex flex-wrap gap-2">
          {TYPE_COLORS.map((c, i) => (
            <label key={c.key} className="relative cursor-pointer">
              <input type="radio" name="color" value={c.key} defaultChecked={(type?.color ?? "t1") === c.key || (!type && i === 0)} className="peer sr-only" />
              <span className={`block size-8 rounded-full ring-offset-2 ring-offset-paper peer-checked:ring-2 peer-checked:ring-ink peer-focus-visible:outline-2 peer-focus-visible:outline-primary ${c.bg}`} />
              <span className="sr-only">{c.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn btn-ghost">Cancel</button>
        <SubmitButton pendingText="Saving…">{type ? "Save type" : "Add type"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

/** Work types: rename, recolor, reorder, archive. Archived types keep their history. */
export function WorkTypesEditor({ types }: { types: Row[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [, start] = useTransition();
  const toast = useToast();
  const active = types.filter((t) => !t.archived);
  const archived = types.filter((t) => t.archived);

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
        {active.map((t, i) =>
          editing === t.id ? (
            <li key={t.id} className="p-2">
              <TypeForm type={t} onDone={() => setEditing(null)} />
            </li>
          ) : (
            <li key={t.id} className="flex min-h-12 items-center gap-3 px-3 py-1.5">
              <span aria-hidden className={`size-3 shrink-0 rounded-full ${typeColor(t.color)?.bg ?? ""}`} />
              <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
              {t.role && <span className="text-[12.5px] text-muted max-sm:hidden">Auto: {t.role === "client" ? "client sessions" : "content sessions"}</span>}
              <div className="flex">
                <button type="button" disabled={i === 0} onClick={() => start(() => moveWorkType(t.id, -1))} aria-label={`Move ${t.name} up`} className="icon-btn size-9 disabled:opacity-30">
                  <ArrowUp size={15} aria-hidden />
                </button>
                <button type="button" disabled={i === active.length - 1} onClick={() => start(() => moveWorkType(t.id, 1))} aria-label={`Move ${t.name} down`} className="icon-btn size-9 disabled:opacity-30">
                  <ArrowDown size={15} aria-hidden />
                </button>
                <button type="button" onClick={() => setEditing(t.id)} aria-label={`Edit ${t.name}`} className="icon-btn size-9">
                  <Pencil size={15} aria-hidden />
                </button>
                <button type="button" onClick={() =>
                    start(async () => {
                      await setWorkTypeArchived(t.id, true);
                      toast({ title: `“${t.name}” archived`, action: { label: "Undo", onClick: () => setWorkTypeArchived(t.id, false) } });
                    })
                  } aria-label={`Archive ${t.name}`} title="Archive: keeps its history" className="icon-btn size-9">
                  <Archive size={15} aria-hidden />
                </button>
              </div>
            </li>
          ),
        )}
      </ul>

      {editing === "new" ? (
        <TypeForm onDone={() => setEditing(null)} />
      ) : (
        <button type="button" onClick={() => setEditing("new")} className="btn">
          <Plus size={15} aria-hidden /> New type
        </button>
      )}

      {archived.length > 0 && (
        <Collapsible summary="Archived" count={archived.length}>
          <ul>
            {archived.map((t) => (
              <li key={t.id} className="flex min-h-11 items-center gap-3">
                <span aria-hidden className={`size-3 rounded-full opacity-50 ${typeColor(t.color)?.bg ?? ""}`} />
                <span className="flex-1 text-muted">{t.name}</span>
                <button type="button" onClick={() =>
                    start(async () => {
                      await setWorkTypeArchived(t.id, false);
                      toast({ title: `“${t.name}” restored` });
                    })
                  } className="btn btn-ghost btn-sm">
                  <ArchiveRestore size={14} aria-hidden /> Restore
                </button>
              </li>
            ))}
          </ul>
        </Collapsible>
      )}
    </div>
  );
}
