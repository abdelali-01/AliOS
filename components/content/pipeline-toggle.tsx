"use client";

import { Ellipsis } from "lucide-react";
import { setShowPipelineData } from "@/app/actions/pipeline";
import { Menu, MenuCheckboxItem } from "../ui/menu";
import { useToast } from "../ui/toaster";

/** The studio's ⋯ menu: turns the pipeline's data (What wins, Ideas log, Signals, rejected ideas) on or off. */
export function PipelineToggle({ on }: { on: boolean }) {
  const toast = useToast();
  return (
    <Menu label="Content options" trigger={<Ellipsis size={16} aria-hidden />} triggerClassName="icon-btn hit" width="w-60">
      <MenuCheckboxItem
        checked={on}
        onSelect={async (next) => {
          await setShowPipelineData(next);
          toast({ title: next ? "Pipeline data shown" : "Pipeline data hidden" });
        }}
      >
        Show pipeline data
      </MenuCheckboxItem>
    </Menu>
  );
}
