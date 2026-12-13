"use client";

import { useEffect, useRef, useState } from "react";
import { decodeContext, encodeContext, type ContextOptions } from "@/lib/work-context";

/**
 * One picker for what work belongs to: a project or a deal. Picking a project
 * also counts it for its client deal, and the other way round.
 *
 * In a form it posts `projectId` and `dealId`; with `onChange` it reports the choice.
 */
export function ContextPicker({
  id,
  options,
  defaultValue,
  onChange,
  className = "input",
  emptyLabel = "No lead or project",
}: {
  id: string;
  options: ContextOptions;
  defaultValue?: { dealId?: string | null; projectId?: string | null };
  onChange?: (value: { dealId: string | null; projectId: string | null }) => void;
  className?: string;
  emptyLabel?: string;
}) {
  const initial = encodeContext(defaultValue ?? {});
  const [value, setValue] = useState(initial);
  const picked = decodeContext(value);
  const select = useRef<HTMLSelectElement>(null);

  // A form that resets after saving starts the picker over too, hidden fields included.
  useEffect(() => {
    const form = select.current?.form;
    if (!form) return;
    const reset = () => setValue(initial);
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [initial]);
  // A value no longer offered (an archived project…) stays selectable rather than silently changing.
  const known =
    !value ||
    options.projects.some((p) => `project:${p.id}` === value) ||
    options.deals.some((d) => `deal:${d.id}` === value);

  return (
    <>
      <select
        ref={select}
        id={id}
        value={value}
        onChange={(e) => {
          setValue(e.currentTarget.value);
          onChange?.(decodeContext(e.currentTarget.value));
        }}
        className={className}
      >
        <option value="">{emptyLabel}</option>
        {!known && <option value={value}>Current</option>}
        {options.projects.length > 0 && (
          <optgroup label="Projects">
            {options.projects.map((p) => (
              <option key={p.id} value={`project:${p.id}`}>{p.name}</option>
            ))}
          </optgroup>
        )}
        {options.deals.length > 0 && (
          <optgroup label="Leads">
            {options.deals.map((d) => (
              <option key={d.id} value={`deal:${d.id}`}>{d.title}</option>
            ))}
          </optgroup>
        )}
      </select>
      {!onChange && (
        <>
          <input type="hidden" name="projectId" value={picked.projectId ?? ""} />
          <input type="hidden" name="dealId" value={picked.dealId ?? ""} />
        </>
      )}
    </>
  );
}
