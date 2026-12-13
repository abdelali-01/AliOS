import type { ReactNode } from "react";

const WIDTH = {
  /** Boards that use every pixel: Pipeline, Content. */
  full: "max-w-none",
  /** Most pages. */
  default: "max-w-[1200px]",
  /** Forms and single lists. */
  narrow: "max-w-[760px]",
};

/** The one page container: three widths, shared padding. */
export function Page({
  width = "default",
  className = "",
  children,
}: {
  width?: keyof typeof WIDTH;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`mx-auto w-full ${WIDTH[width]} pt-4 pr-[max(1rem,env(safe-area-inset-right))] pb-16 pl-[max(1rem,env(safe-area-inset-left))] sm:px-6 lg:px-10 lg:pt-6 ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * A page that fills the screen under the top bar on wide screens, for
 * workspaces whose columns scroll on their own (the document editor).
 */
export function WorkspacePage({ children }: { children: ReactNode }) {
  return (
    <div className="w-full px-[max(1rem,env(safe-area-inset-left))] pt-4 pb-10 sm:px-6 xl:h-[calc(100dvh-var(--topbar-h))] xl:overflow-hidden xl:pb-4">
      {children}
    </div>
  );
}
