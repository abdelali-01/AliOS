"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { FolderKanban } from "lucide-react";
import { createProject } from "@/app/actions/projects";
import { CURRENCIES } from "@/lib/stages";
import { PROJECT_KINDS, PROJECT_KIND_LABEL, type ProjectKind } from "@/lib/projects";
import { ActionForm, SubmitButton } from "../action-form";
import { Modal } from "../ui/modal";

export type TemplateChoice = { id: string; name: string; kind: string; description: string | null; stages: string[] };

export type ProjectSetup = { templates: TemplateChoice[]; currency: string };

export function NewProjectButton({
  templates,
  currency,
  className = "btn btn-primary",
  label = "New project",
  defaults,
  defaultOpen = false,
  prices = true,
}: {
  templates: TemplateChoice[];
  currency: string;
  className?: string;
  label?: string;
  defaults?: ProjectDefaults;
  /** Open on load, for the command palette's "New project". */
  defaultOpen?: boolean;
  /** Members don't set or see prices (lib/prices.ts). */
  prices?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  // "New project" from the top bar or Ctrl+K while already on /projects only
  // changes ?new=1, so open on that change too, not just on mount (PQA.F8).
  const [askedBefore, setAskedBefore] = useState(defaultOpen);
  if (defaultOpen !== askedBefore) {
    setAskedBefore(defaultOpen);
    if (defaultOpen) setOpen(true);
  }
  const router = useRouter();
  const pathname = usePathname();
  const close = () => {
    setOpen(false);
    // Drop ?new=1, so asking again changes the URL and opens it again.
    if (defaultOpen) router.replace(pathname, { scroll: false });
  };
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <FolderKanban size={16} aria-hidden /> {label}
      </button>
      <NewProjectModal open={open} onClose={close} templates={templates} currency={currency} defaults={defaults} prices={prices} />
    </>
  );
}

export type ProjectDefaults = { name?: string; kind?: ProjectKind; title?: string; description?: string };

/** The new-project form. Client work doesn't start here: a lead becomes its project when it's won. */
export function NewProjectModal({
  open,
  onClose,
  templates,
  currency,
  defaults,
  prices = true,
}: {
  open: boolean;
  onClose: () => void;
  templates: TemplateChoice[];
  currency: string;
  defaults?: ProjectDefaults;
  prices?: boolean;
}) {
  // A client deal starts on a client process, when there is one.
  const preferred = (defaults?.kind && templates.find((t) => t.kind === defaults.kind)) || templates[0];
  const [templateId, setTemplateId] = useState(preferred?.id ?? "");
  const chosen = templates.find((t) => t.id === templateId);
  const [kind, setKind] = useState<ProjectKind>(defaults?.kind ?? (chosen?.kind as ProjectKind) ?? "product");

  const pick = (id: string) => {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (t && (PROJECT_KINDS as readonly string[]).includes(t.kind)) setKind(t.kind as ProjectKind);
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="lg"
        title={defaults?.title ?? "New project"}
        description={defaults?.description ?? "For your own products and goals. Client work starts as a lead and becomes a project when you win it."}
      >
        <ActionForm action={createProject} className="space-y-5">
          <div>
            <label htmlFor="np-name" className="label">Name</label>
            <input id="np-name" name="name" required maxLength={120} className="input" placeholder="Vitrina" defaultValue={defaults?.name} autoFocus />
          </div>

          <fieldset>
            <legend className="label">Process</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {templates.map((t) => (
                <label
                  key={t.id}
                  className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3 transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-primary/30 ${
                    t.id === templateId ? "border-primary bg-primary/5" : "border-line hover:border-line-strong"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <input type="radio" name="templateId" value={t.id} checked={t.id === templateId} onChange={() => pick(t.id)} className="accent-[var(--primary)]" />
                    <span className="font-semibold">{t.name}</span>
                  </span>
                  {t.stages.length > 0 && (
                    <span className="text-[12.5px] leading-snug text-muted">{t.stages.join(" → ")}</span>
                  )}
                </label>
              ))}
              <label
                className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3 transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-primary/30 ${
                  templateId === "" ? "border-primary bg-primary/5" : "border-line hover:border-line-strong"
                }`}
              >
                <span className="flex items-center gap-2">
                  <input type="radio" name="templateId" value="" checked={templateId === ""} onChange={() => pick("")} className="accent-[var(--primary)]" />
                  <span className="font-semibold">Blank</span>
                </span>
                <span className="text-[12.5px] text-muted">No stages. Add your own on the project.</span>
              </label>
            </div>
            <p className="hint mt-2">
              Edit these processes in <Link href="/settings/processes" className="text-primary hover:underline">Settings → Processes</Link>.
            </p>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="np-kind" className="label">Type</label>
              <select id="np-kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value as ProjectKind)} className="input">
                {PROJECT_KINDS.map((k) => (
                  <option key={k} value={k}>{PROJECT_KIND_LABEL[k]}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="np-deadline" className="label">Deadline <span className="font-normal text-faint">(optional)</span></label>
              <input id="np-deadline" name="deadline" type="date" className="input" />
            </div>
            {prices ? (
            <div>
              <label htmlFor="np-budget" className="label">Spending limit <span className="font-normal text-faint">(optional)</span></label>
              <div className="flex gap-2">
                <input id="np-budget" name="budget" inputMode="decimal" className="input num min-w-0 flex-1" placeholder="0" />
                <label htmlFor="np-currency" className="sr-only">Currency</label>
                <select id="np-currency" name="currency" defaultValue={currency} className="input w-24">
                  {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
            </div>
            ) : (
              <input type="hidden" name="currency" value={currency} />
            )}
            <div>
              <label htmlFor="np-hours" className="label">Time estimate <span className="font-normal text-faint">(hours)</span></label>
              <input id="np-hours" name="estimateHours" inputMode="numeric" className="input num" placeholder="40" />
            </div>
          </div>

          <div>
            <label htmlFor="np-desc" className="label">What is it? <span className="font-normal text-faint">(optional)</span></label>
            <textarea id="np-desc" name="description" rows={2} className="input" />
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <SubmitButton pendingText="Creating…">Create project</SubmitButton>
          </div>
        </ActionForm>
      </Modal>
    </>
  );
}
