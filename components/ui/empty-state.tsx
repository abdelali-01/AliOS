import type { ReactNode } from "react";
import { Scene, type SceneKind } from "../illustrations/scenes";

export function EmptyState({
  title,
  children,
  action,
  compact = false,
  scene = "generic",
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  /** The picture for this screen (components/illustrations/scenes.tsx). */
  scene?: SceneKind;
}) {
  if (compact) {
    return (
      <div className="py-4 text-muted">
        <span className="font-medium text-ink">{title}</span> {children}
        {action && <div className="mt-2">{action}</div>}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <Scene kind={scene} />
      <p className="mt-4 font-display text-[16px] font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-sm text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
