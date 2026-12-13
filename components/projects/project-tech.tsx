import { ExternalLink } from "lucide-react";
import { updateProject } from "@/app/actions/projects";
import type { Project } from "@/lib/db/schema";
import { formatDay } from "@/lib/dates";
import { ActionForm, SubmitButton } from "../action-form";
import { Pill } from "../ui/pill";

/** Where the job lives: repository, staging and live sites, hosting, domain, and deploy notes. */
export function ProjectTech({ project }: { project: Project }) {
  const field = (name: keyof Project, label: string, type = "text", placeholder = "") => (
    <div>
      <label htmlFor={`t-${name}`} className="label">{label}</label>
      <input id={`t-${name}`} name={name} type={type} defaultValue={(project[name] as string | null) ?? ""} placeholder={placeholder} className="input" />
    </div>
  );
  const links = (
    [
      ["Repository", project.repoUrl],
      ["Staging", project.stagingUrl],
      ["Live site", project.prodUrl],
    ] as const
  ).filter(([, u]) => u) as unknown as [string, string][];

  return (
    <div className="space-y-8">
      {(links.length > 0 || project.domainRenewal) && (
        <div className="flex flex-wrap items-center gap-2">
          {links.map(([label, href]) => (
            <a key={label} href={href} target="_blank" rel="noreferrer" className="btn">
              {label} <ExternalLink size={13} aria-hidden />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ))}
          {project.domainRenewal && <Pill tone="neutral">Domain renews {formatDay(project.domainRenewal)}</Pill>}
        </div>
      )}
      <ActionForm action={updateProject} successText="Tech details saved" className="sheet grid gap-4 p-6 sm:grid-cols-2">
        <input type="hidden" name="id" value={project.id} />
        {field("repoUrl", "Repository", "url", "https://github.com/…")}
        {field("stack", "Stack", "text", "Next.js, Postgres, Tailwind")}
        {field("stagingUrl", "Staging URL", "url")}
        {field("prodUrl", "Live URL", "url")}
        {field("hosting", "Hosting", "text", "Vercel, Hostinger, VPS…")}
        {field("domain", "Domain")}
        {field("domainRenewal", "Domain renews on", "date")}
        <div className="sm:col-span-2">
          <label htmlFor="t-techNotes" className="label">Environment notes</label>
          <textarea
            id="t-techNotes"
            name="techNotes"
            rows={5}
            defaultValue={project.techNotes ?? ""}
            className="input"
            placeholder="Deploy steps, env variables to set, gotchas. Passwords belong in the Vault, not here."
          />
        </div>
        <div className="sm:col-span-2">
          <SubmitButton pendingText="Saving…">Save tech details</SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}
