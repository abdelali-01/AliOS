"use client";

import { useTransition } from "react";
import { Archive, ArchiveRestore } from "lucide-react";
import { archiveResource } from "@/app/actions/content";
import { useToast } from "../ui/toaster";

/** Archiving takes a lead magnet out of the pickers; posts that use it keep it. */
export function ArchiveResource({ id, archived, title }: { id: string; archived: boolean; title: string }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={archived ? `Bring back ${title}` : `Archive ${title}`}
      title={archived ? "Bring back" : "Archive"}
      onClick={() =>
        start(async () => {
          await archiveResource(id, !archived);
          toast({
            title: archived ? `“${title}” brought back` : `“${title}” archived`,
            action: { label: "Undo", onClick: () => archiveResource(id, archived) },
          });
        })
      }
      className="icon-btn hit"
    >
      {archived ? <ArchiveRestore size={15} aria-hidden /> : <Archive size={15} aria-hidden />}
    </button>
  );
}
