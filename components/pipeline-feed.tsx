"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import { DEFAULT_PIPELINE, type Pipeline } from "@/lib/stages";

// The current workspace's lead stages (P4.3), for parts only shown on
// interaction (the follow-up sheet, the command palette). Pages that render
// stages on load pass them as props instead, so the first paint is right.
let current: Pipeline = DEFAULT_PIPELINE;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Renders nothing: hands the layout's pipeline to the components that read usePipeline(). */
export function PipelineFeed({ stages }: { stages: Pipeline }) {
  const key = JSON.stringify(stages);
  useLayoutEffect(() => {
    current = JSON.parse(key) as Pipeline;
    listeners.forEach((fn) => fn());
  }, [key]);
  return null;
}

export const usePipeline = () => useSyncExternalStore(subscribe, () => current, () => DEFAULT_PIPELINE);
