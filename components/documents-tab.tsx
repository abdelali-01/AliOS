import type { ReactNode } from "react";

/**
 * A lead's or project's Documents tab: what you wrote on the left, what was
 * uploaded on the right, side by side when the column has room and stacked
 * when it doesn't (it sizes to its own width, not the window's).
 */
export function DocumentsTab({ written, files }: { written: ReactNode; files: ReactNode }) {
  return (
    <div className="@container">
      <div className="grid grid-cols-1 items-start gap-10 @3xl:grid-cols-2 @3xl:gap-8">
        <div className="min-w-0 space-y-8">{written}</div>
        <div className="min-w-0">{files}</div>
      </div>
    </div>
  );
}
