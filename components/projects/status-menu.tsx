"use client";

import { useOptimistic, useTransition } from "react";
import { openUpgrade } from "../billing/open-upgrade";
import { ChevronDown } from "lucide-react";
import { setProjectStatus } from "@/app/actions/projects";
import { PROJECT_STATUSES, PROJECT_STATUS_LABEL, type ProjectStatus } from "@/lib/projects";
import { Menu, MenuRadioItem } from "../ui/menu";
import { useToast } from "../ui/toaster";
import { StatusBadge } from "./status";

export function StatusMenu({ projectId, status }: { projectId: string; status: ProjectStatus }) {
  const [current, setCurrent] = useOptimistic(status);
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  const go = (next: ProjectStatus) =>
    startTransition(async () => {
      const previous = current;
      setCurrent(next);
      const { notice, error, upgrade } = await setProjectStatus(projectId, next);
      // Refused (a plan limit, P5.9): the status stays, and the reason shows.
      if (error) {
        if (upgrade) openUpgrade(error);
        else toast({ title: error, tone: "error" });
        return;
      }
      toast({
        title: `Status: ${PROJECT_STATUS_LABEL[next]}`,
        action: { label: "Undo", onClick: async () => void (await setProjectStatus(projectId, previous)) },
      });
      if (notice) toast({ title: notice });
    });

  return (
    <Menu
      label={`Status: ${PROJECT_STATUS_LABEL[current]}. Change status`}
      showTitle={false}
      triggerClassName="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full pr-1.5 hover:bg-tint"
      align="start"
      width="w-48"
      trigger={
        <span aria-busy={pending} className="inline-flex items-center gap-1">
          <StatusBadge status={current} />
          <ChevronDown size={14} aria-hidden className="text-muted" />
        </span>
      }
    >
      {PROJECT_STATUSES.map((s) => (
        <MenuRadioItem key={s} checked={s === current} onSelect={() => s !== current && go(s)}>
          {PROJECT_STATUS_LABEL[s]}
        </MenuRadioItem>
      ))}
    </Menu>
  );
}
