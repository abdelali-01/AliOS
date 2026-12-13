"use client";

import { useRouter } from "next/navigation";
import type { StageHint } from "@/app/actions/deals";
import { closeDealTasks, reopenTasks } from "@/app/actions/tasks";
import { projectHref } from "@/lib/routes";
import { openUpgrade } from "../billing/open-upgrade";
import { useToast } from "../ui/toaster";

/**
 * Turns what a stage move did into the next step on screen: a won lead opens
 * as its new project; a lost one offers to close its tasks.
 */
export function useStageHints() {
  const toast = useToast();
  const router = useRouter();

  const handle = (hint: StageHint | undefined, deal: { id: string; title: string }) => {
    if (!hint) return;
    // Refused by a plan limit (P5.9): the lead stays where it was.
    if (hint.refused) {
      if (hint.refused.upgrade) openUpgrade(hint.refused.message);
      else toast({ title: hint.refused.message, tone: "error" });
      return;
    }
    if (hint.project) {
      toast({ title: `Won. “${deal.title}” is now a project.` });
      router.push(projectHref(hint.project.id));
    }
    if (hint.openTasks) {
      const n = hint.openTasks;
      toast({
        title: `${n} open ${n === 1 ? "task" : "tasks"} left on ${deal.title}`,
        action: {
          label: "Close them",
          onClick: async () => {
            const ids = await closeDealTasks(deal.id);
            toast({ title: `Closed ${ids.length} ${ids.length === 1 ? "task" : "tasks"}`, action: { label: "Undo", onClick: () => reopenTasks(ids) } });
          },
        },
      });
    }
  };

  return { handle };
}
