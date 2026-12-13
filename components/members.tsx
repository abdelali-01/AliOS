"use client";

import { useLayoutEffect, useState, useSyncExternalStore, useTransition } from "react";
import { assignTo } from "@/app/actions/assignees";
import type { Assignable } from "@/lib/assignees";
import { initials } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useToast } from "./ui/toaster";

export type Member = { id: string; name: string };
type Members = { me: string | null; members: Member[]; assigning: boolean };

// The current workspace's members, for assignee chips and pickers (P3.4). The
// layout renders <MembersFeed> on every request (so a workspace switch brings
// its people) and it publishes them here; any component can read them.
// `assigning` is off in a personal workspace: it only ever has its owner, so
// there is no one to assign to and the chips and pickers stay hidden.
const EMPTY: Members = { me: null, members: [], assigning: false };
let current: Members = EMPTY;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Renders nothing: hands the layout's member list to the chips and pickers. */
export function MembersFeed({ me, members, assigning }: Members) {
  const key = JSON.stringify({ me, members, assigning });
  useLayoutEffect(() => {
    current = JSON.parse(key) as Members;
    listeners.forEach((fn) => fn());
  }, [key]);
  return null;
}

export const useMembers = () => useSyncExternalStore(subscribe, () => current, () => EMPTY);

/** Whether this workspace has assignees at all: teams do, personal workspaces don't. */
export const useAssigning = () => useMembers().assigning;

/** Who an item is assigned to: their initials, with the name for screen readers and on hover. Nothing when unassigned. */
export function Assignee({ id, size = 22, className = "" }: { id: string | null | undefined; size?: number; className?: string }) {
  const { members, me, assigning } = useMembers();
  if (!id || !assigning) return null;
  const m = members.find((x) => x.id === id);
  const name = m?.name ?? t("assignees.someone");
  const label = id === me ? t("assignees.you", { name }) : t("assignees.assignedTo", { name });
  return (
    <span
      title={label}
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-tint font-semibold text-ink ring-1 ring-line ${className}`}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      <span aria-hidden>{m ? initials(m.name) : "?"}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Choose who an item is assigned to. Saves straight away. */
export function AssigneePicker({ kind, id, value, className = "" }: { kind: Assignable; id: string; value: string | null | undefined; className?: string }) {
  const { members, assigning } = useMembers();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [current, setCurrent] = useState(value ?? "");
  // A new value from the server (after a save or a refresh) replaces what's shown.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setCurrent(value ?? "");
  }
  if (!assigning) return null;
  return (
    <label className={`inline-flex items-center gap-2 text-[13.5px] ${className}`}>
      <span className="text-muted">{t("assignees.label")}</span>
      <select
        value={current}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          const before = current;
          setCurrent(next);
          start(async () => {
            const res = await assignTo(kind, id, next || null);
            if (res.error) {
              setCurrent(before);
              toast({ title: res.error, tone: "error" });
            }
          });
        }}
        className="input min-h-9 w-auto py-1"
      >
        <option value="">{t("assignees.nobody")}</option>
        {/* Until the member list arrives, keep the current assignee instead of showing "Nobody". */}
        {current && !members.some((m) => m.id === current) && <option value={current}>{t("assignees.loading")}</option>}
        {members.map((m) => (
          <option key={m.id} value={m.id}>{m.name}</option>
        ))}
      </select>
    </label>
  );
}
