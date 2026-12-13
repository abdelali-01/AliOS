"use client";

import { useTransition } from "react";
import { restoreScript } from "@/app/actions/content";
import { useToast } from "../ui/toaster";

/** Puts an earlier script back. The current one becomes a version, so it can be restored in turn. */
export function RestoreVersion({ id, versionId }: { id: string; versionId: string }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const data = new FormData();
          data.set("id", id);
          data.set("versionId", versionId);
          await restoreScript(data);
          toast({ title: "Version restored. The script you had is in Earlier versions" });
        })
      }
      className="link mt-2 min-h-11 cursor-pointer text-[13px] pointer-coarse:inline-flex pointer-coarse:items-center"
    >
      {pending ? "Restoring…" : "Restore this version"}
    </button>
  );
}
