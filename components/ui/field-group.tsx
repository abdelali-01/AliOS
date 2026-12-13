import { useId, type ReactNode } from "react";

/**
 * One topic inside a settings page: the title and why it matters on the left,
 * its fields on the right. Groups are separated by a hairline, not boxed.
 */
export function FieldGroup({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-x-8 gap-y-4 border-t border-line py-7 first:border-t-0 first:pt-0 md:grid-cols-[200px_minmax(0,1fr)]">
      <div>
        <h3 id={id} className="font-sans text-[14px] font-semibold">{title}</h3>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p>}
      </div>
      <div className="min-w-0 space-y-4">{children}</div>
    </section>
  );
}

/** A settings page's own heading, under its hub's header card and tabs (components/settings/hub-tabs.tsx), so one level down. */
export function SettingsHeader({ title, description, action }: { title: string; description: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 className="font-display text-[19px] leading-tight font-semibold text-ink">{title}</h2>
        {description && <p className="mt-1 max-w-[64ch] text-[14px] text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}
