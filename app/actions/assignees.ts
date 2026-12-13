"use server";

import { refresh } from "next/cache";
import { requireWorkspace } from "@/lib/auth";
import { ASSIGNABLE, assign, type Assignable } from "@/lib/assignees";
import { asFormState } from "@/lib/ops/errors";

/** The assignee picker: give an item to a member of this workspace, or to nobody. */
export async function assignTo(kind: Assignable, id: string, userId: string | null): Promise<{ error?: string }> {
  const { scope } = await requireWorkspace();
  if (!ASSIGNABLE.includes(kind)) return { error: "Unknown item." };
  const res = await asFormState(() => assign(scope, kind, id, userId || null));
  if ("error" in res) return res;
  refresh();
  return {};
}
