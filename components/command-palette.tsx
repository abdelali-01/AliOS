"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { SearchHit } from "@/lib/search";
import {
  ArrowLeft,
  Clapperboard,
  Lightbulb,
  CornerDownLeft,
  FileText,
  FolderKanban,
  ListChecks,
  Receipt,
  ListPlus,
  Maximize2,
  NotebookPen,
  Search,
  Settings,
  SquareKanban,
  Sparkles,
  Timer,
  UserPlus,
  Users,
  ArrowLeftRight,
  type LucideIcon,
} from "lucide-react";
import { switchTo } from "@/app/actions/workspaces";
import { t } from "@/lib/i18n";
import { allItems, navFor, type WorkspaceKind } from "@/lib/nav";
import { NAV_ICONS } from "./nav-icons";
import { settingsGroupsFor } from "@/lib/settings-sections";
import { SETTINGS_ICONS } from "./settings-icons";
import { quickAddLead, addNote } from "@/app/actions/deals";
import { addTask } from "@/app/actions/tasks";
import { addIdea } from "@/app/actions/content";
import { listWorkTypesForPicker, startTimer } from "@/app/actions/time";
import { FOCUS_BLOCKS, typeColor } from "@/lib/focus";
import { stageLabel } from "@/lib/stages";
import { usePipeline } from "./pipeline-feed";
import { useToast } from "./ui/toaster";
import { openFocusMode } from "./focus-mode/events";

type TaskHit = { id: string; title: string; hint: string | null };
type DealHit = { id: string; title: string; stage: string; contactName: string | null; company: string | null; projectId: string | null };
type Mode =
  | { kind: "search" }
  | { kind: "lead" }
  | { kind: "task" }
  | { kind: "note-pick" }
  | { kind: "note"; deal: DealHit }
  | { kind: "timer-pick" }
  | { kind: "idea" };
/** What a timer is started on; any of them, or none for a plain timer. */
export type TimerOn = { taskId?: string; dealId?: string | null; projectId?: string | null; contentPieceId?: string; description?: string };
type Target = { href: string } | { mode: Mode } | { timer: TimerOn | null; title: string } | { focusMode: true } | { workspace: string };
type ClientHit = { id: string; name: string; contactName: string | null };
/** The workspaces the palette can switch to (from the layout). */
export type PaletteWorkspace = { id: string; name: string; kind: "personal" | "team" };
type Item = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  target: Target;
  /** First item of its group: shows the group heading. */
  first?: boolean;
};

export const OPEN_PALETTE_EVENT = "alios:palette";

const WORK_GROUP: Record<SearchHit["kind"], string> = { task: "Tasks", invoice: "Invoices", document: "Documents", content: "Content" };
const WORK_ICON: Record<SearchHit["kind"], LucideIcon> = { task: ListChecks, invoice: Receipt, document: FileText, content: Clapperboard };

export type PaletteStart = "timer" | "focus" | "lead" | "task" | "idea";
/** Straight to the timer options, already aimed at something (a task, a lead, a piece…). */
export type PaletteTimerStart = { start: "timer" | "focus"; on: TimerOn; title: string };

/** Opens the palette, optionally straight into one of its "create" flows. */
export function openPalette(start?: PaletteStart | PaletteTimerStart) {
  window.dispatchEvent(new CustomEvent(OPEN_PALETTE_EVENT, { detail: start }));
}

/** Inline text button that opens the palette, for copy like "search for it". */
export function PaletteLink({ start, children, className = "link cursor-pointer" }: { start?: PaletteStart; children: ReactNode; className?: string }) {
  return (
    <button type="button" onClick={() => openPalette(start)} className={className}>
      {children}
    </button>
  );
}

// [label, href, icon]: the nav for this workspace (lib/nav.ts) and its settings
// sections, so the palette never lists a page the sidebar doesn't.
function pagesFor(kind: WorkspaceKind, canSeeMoney: boolean, earner: boolean, hosted: boolean): [string, string, LucideIcon][] {
  return [
    ...allItems(navFor({ kind, canSeeMoney })).map((i): [string, string, LucideIcon] => [t(i.label), i.href, NAV_ICONS[i.icon]]),
    [t("nav.settings"), "/settings", Settings],
    // "Settings: Plan & billing › Overview": the hub names the page (2026-12-06).
    ...settingsGroupsFor(kind, earner, hosted).flatMap((g) =>
      g.items.map((s): [string, string, LucideIcon] => [`${t("nav.settings")}: ${g.items.length > 1 ? `${g.label} › ${s.label}` : s.label}`, s.href, SETTINGS_ICONS[s.icon]]),
    ),
  ];
}

export function CommandPalette({
  workspaces = [],
  currentWorkspaceId,
  canSeeMoney = true,
  workspaceKind = "personal",
  earner = false,
  hosted = true,
}: { workspaces?: PaletteWorkspace[]; currentWorkspaceId?: string; canSeeMoney?: boolean; workspaceKind?: WorkspaceKind; earner?: boolean; /** The service sells plans (lib/edition.ts): Plan and Earn pages exist. */ hosted?: boolean } = {}) {
  const router = useRouter();
  const toast = useToast();
  const stages = usePipeline();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [mode, setMode] = useState<Mode>({ kind: "search" });
  const [query, setQuery] = useState("");
  const [deals, setDeals] = useState<DealHit[]>([]);
  const [tasks, setTasks] = useState<TaskHit[]>([]);
  const [projects, setProjects] = useState<{ id: string; name: string; status: string; clientName: string | null }[]>([]);
  const [work, setWork] = useState<SearchHit[]>([]);
  const [clients, setClients] = useState<ClientHit[]>([]);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  // Timer options: 0 is a free timer, otherwise a focus block of that many minutes.
  const [block, setBlock] = useState<number>(0);
  const [workTypeId, setWorkTypeId] = useState<string>("");
  const [types, setTypes] = useState<{ id: string; name: string; color: string }[]>([]);
  // The timer's target when opened from one ("Start a timer on …"); typing drops it to pick something else.
  const [preset, setPreset] = useState<{ on: TimerOn; title: string } | null>(null);

  const open = useCallback((detail?: unknown) => {
    const aimed = typeof detail === "object" && detail ? (detail as PaletteTimerStart) : null;
    const start = aimed ? aimed.start : detail;
    setPreset(aimed ? { on: aimed.on, title: aimed.title } : null);
    setMode(
      start === "timer" || start === "focus"
        ? { kind: "timer-pick" }
        : start === "lead" || start === "task" || start === "idea"
          ? { kind: start }
          : { kind: "search" },
    );
    setQuery("");
    setActive(0);
    setBlock(start === "focus" ? 50 : 0);
    setWorkTypeId("");
    dialog.current?.showModal();
    requestAnimationFrame(() => input.current?.focus());
  }, []);
  const close = useCallback(() => dialog.current?.close(), []);

  // ⌘K / Ctrl+K anywhere, and "/" when not typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable=true]");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing && !dialog.current?.open)) {
        e.preventDefault();
        if (dialog.current?.open) close();
        else open();
      }
    };
    const onOpen = (e: Event) => open((e as CustomEvent).detail);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, onOpen);
    };
  }, [open, close]);

  // Work types for the timer, loaded when the timer flow opens.
  useEffect(() => {
    if (mode.kind !== "timer-pick") return;
    let live = true;
    listWorkTypesForPicker().then((t) => live && setTypes(t), () => {});
    return () => {
      live = false;
    };
  }, [mode.kind]);

  // Deal search, debounced.
  const timerPick = mode.kind === "timer-pick";
  const searching = mode.kind === "search" || mode.kind === "note-pick" || timerPick;
  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}${timerPick ? "&for=timer" : ""}`, { signal: controller.signal });
        if (res.ok) {
          const body = await res.json();
          setDeals(body.deals);
          setTasks(body.tasks ?? []);
          setProjects(body.projects ?? []);
          setWork(body.work ?? []);
          setClients(body.clients ?? []);
        }
      } catch {}
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, searching, timerPick]);

  const go = useCallback(
    (href: string) => {
      close();
      router.push(href);
    },
    [close, router],
  );

  const startMode = (next: Mode) => {
    setMode(next);
    setPreset(null);
    setQuery("");
    setActive(0);
    requestAnimationFrame(() => input.current?.focus());
  };

  const items: Item[] = useMemo(() => {
    let list: Item[];
    if (mode.kind === "note-pick") {
      list = deals.map((d) => ({
        id: `pick-${d.id}`,
        group: "Add the note to",
        label: d.title,
        hint: [d.contactName, d.company].filter(Boolean).join(", "),
        icon: NotebookPen,
        target: { mode: { kind: "note", deal: d } },
      }));
    } else if (mode.kind === "timer-pick" && preset) {
      list = [
        {
          id: "timer-preset",
          group: `On “${preset.title}”`,
          label: block ? `Start a ${block}-minute focus block` : "Start the timer",
          icon: Timer,
          target: { timer: preset.on, title: preset.title },
        },
        { id: "timer-other", group: "Or", label: "Time something else", icon: Search, target: { mode: { kind: "timer-pick" } } },
      ];
    } else if (mode.kind === "timer-pick") {
      list = [
        ...(query.trim() ? [] : [{ id: "timer-none", group: "Start a timer on", label: "Nothing in particular", icon: Timer, target: { timer: null, title: "" } } satisfies Item]),
        ...tasks.map((t) => ({
          id: `timer-t-${t.id}`,
          group: query.trim() ? "Tasks" : "Today's tasks",
          label: t.title,
          hint: t.hint ?? undefined,
          icon: ListChecks,
          target: { timer: { taskId: t.id }, title: t.title },
        })),
        ...projects.map((p) => ({
          id: `timer-p-${p.id}`,
          group: "Projects",
          label: p.name,
          icon: FolderKanban,
          target: { timer: { projectId: p.id }, title: p.name },
        })),
        ...deals.filter((d) => !d.projectId).map((d) => ({
          id: `timer-${d.id}`,
          group: "Leads",
          label: d.title,
          hint: [d.contactName, d.company].filter(Boolean).join(", "),
          icon: Timer,
          target: { timer: { dealId: d.id }, title: d.title },
        })),
      ];
    } else if (mode.kind !== "search") {
      list = [];
    } else {
      const q = query.trim().toLowerCase();
      const match = (s: string) => !q || s.toLowerCase().includes(q);
      const create: Item[] = (
        [
          { id: "new-lead", group: "Create", label: "New lead", hint: "Just a name, fill the rest later", icon: UserPlus, target: { mode: { kind: "lead" } } },
          { id: "new-task", group: "Create", label: "New task for today", icon: ListPlus, target: { mode: { kind: "task" } } },
          { id: "new-idea", group: "Create", label: "New content idea", icon: Lightbulb, target: { mode: { kind: "idea" } } },
          { id: "new-note", group: "Create", label: "Note on a lead or project", icon: NotebookPen, target: { mode: { kind: "note-pick" } } },
          { id: "start-timer", group: "Create", label: "Start a timer", icon: Timer, target: { mode: { kind: "timer-pick" } } },
          { id: "focus-mode", group: "Create", label: "Focus mode", hint: "Full screen, sounds and breaks", icon: Maximize2, target: { focusMode: true } },
          { id: "check-in", group: "Create", label: "Check in for today", hint: "Energy, a win, an idea", icon: Sparkles, target: { href: "/today?checkin=1#checkin" } },
          { id: "new-project", group: "Create", label: "New project", hint: "From a process template", icon: FolderKanban, target: { href: "/projects?new=1" } },
        ] satisfies Item[]
      ).filter((i) => match(i.label));
      // A deal that became a job is found as the job, under its project.
      const dealItems: Item[] = deals.filter((d) => !d.projectId).map((d) => ({
        id: `deal-${d.id}`,
        group: q ? "Leads" : "Recent leads",
        label: d.title,
        hint: [d.contactName ?? d.company, stageLabel(stages, d.stage)].filter(Boolean).join(" · "),
        icon: SquareKanban,
        target: { href: `/leads/${d.id}` },
      }));
      const pages: Item[] = pagesFor(workspaceKind, canSeeMoney, earner, hosted).filter(([label]) => match(label)).map(([label, href, icon]) => ({
        id: `page-${href}`,
        group: "Go to",
        label,
        icon,
        target: { href },
      }));
      const projectItems: Item[] = projects.map((p) => ({
        id: `project-${p.id}`,
        group: q ? "Projects" : "Recent projects",
        label: p.name,
        hint: p.clientName ? `For ${p.clientName}` : undefined,
        icon: FolderKanban,
        target: { href: `/projects/${p.id}` },
      }));
      const clientItems: Item[] = clients.map((c) => ({
        id: `client-${c.id}`,
        group: q ? "Clients" : "Recent clients",
        label: c.name,
        hint: c.contactName && c.contactName !== c.name ? c.contactName : undefined,
        icon: Users,
        target: { href: `/clients/${c.id}` },
      }));
      // Switching workspace is one Enter away, like any other command.
      const workspaceItems: Item[] = workspaces
        .filter((w) => w.id !== currentWorkspaceId)
        .map((w) => ({ id: `ws-${w.id}`, group: "Switch workspace", label: t("workspaces.switchTo", { name: w.kind === "personal" ? t("workspaces.personal") : w.name }), icon: ArrowLeftRight, target: { workspace: w.id } }))
        .filter((i) => match(i.label));
      const workItems: Item[] = q
        ? work.map((w) => ({ id: `${w.kind}-${w.id}`, group: WORK_GROUP[w.kind], label: w.label, hint: w.hint ?? undefined, icon: WORK_ICON[w.kind], target: { href: w.href } }))
        : [];
      list = q
        ? [...projectItems, ...dealItems, ...clientItems, ...workItems, ...create, ...workspaceItems, ...pages]
        : [...create, ...projectItems, ...dealItems, ...clientItems, ...workspaceItems, ...pages];
    }
    return list.map((item, i) => ({ ...item, first: i === 0 || list[i - 1].group !== item.group }));
  }, [mode, query, deals, tasks, projects, work, clients, workspaces, currentWorkspaceId, canSeeMoney, workspaceKind, earner, hosted, preset, block, stages]);

  const select = (item: Item | undefined) => {
    if (!item) return;
    const target = item.target;
    if ("href" in target) go(target.href);
    else if ("workspace" in target) {
      close();
      switchTo(target.workspace);
    } else if ("focusMode" in target) {
      close();
      openFocusMode();
    } else if ("timer" in target) {
      close();
      const on = target.title ? ` on ${target.title}` : "";
      startTimer({ ...target.timer, mode: block ? "focus" : "free", plannedMinutes: block || null, workTypeId: workTypeId || null }).then(() =>
        toast({ title: block ? `${block}-minute focus block started${on}` : `Timer started${on}` }),
      );
    } else startMode(target.mode);
  };

  const submitCapture = async () => {
    const text = query.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      const data = new FormData();
      if (mode.kind === "lead") {
        data.set("title", text);
        const res = await quickAddLead(undefined, data);
        if (res?.error) return toast({ title: res.error, tone: "error" });
        toast({ title: "Lead added", action: { label: "Open pipeline", onClick: () => router.push("/pipeline") } });
      } else if (mode.kind === "task") {
        data.set("title", text);
        data.set("pinnedToday", "true");
        const res = await addTask(undefined, data);
        if (res?.error) return toast({ title: res.error, tone: "error" });
        toast({ title: "Task added to Today" });
      } else if (mode.kind === "idea") {
        data.set("title", text);
        const res = await addIdea(undefined, data);
        if (res?.error) return toast({ title: res.error, tone: "error" });
        toast({ title: "Idea saved", action: { label: "Open ideas", onClick: () => router.push("/content?view=ideas") } });
      } else if (mode.kind === "note") {
        data.set("id", mode.deal.id);
        data.set("body", text);
        await addNote(data);
        toast({ title: `Note added to “${mode.deal.title}”` });
      }
      close();
    } finally {
      setBusy(false);
    }
  };

  const capturing = mode.kind === "lead" || mode.kind === "task" || mode.kind === "note" || mode.kind === "idea";
  const placeholder =
    mode.kind === "lead"
      ? "New lead, like “Clinic booking app”"
      : mode.kind === "task"
        ? "What needs doing?"
        : mode.kind === "idea"
          ? "The idea, like “3 mistakes juniors make with useEffect”"
        : mode.kind === "note"
          ? `Note for ${mode.deal.title}`
          : mode.kind === "note-pick"
            ? "Which lead or project?"
            : mode.kind === "timer-pick" && preset
              ? "Type to time something else"
            : mode.kind === "timer-pick"
              ? "Time it on which task, lead or project?"
            : "Search leads, projects, tasks, invoices… or jump to a page";

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && mode.kind !== "search") {
      e.preventDefault();
      startMode({ kind: "search" });
      return;
    }
    if (e.key === "Backspace" && !query && mode.kind !== "search") {
      e.preventDefault();
      startMode({ kind: "search" });
      return;
    }
    if (capturing) {
      if (e.key === "Enter") {
        e.preventDefault();
        submitCapture();
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = items.length;
      if (!n) return;
      setActive((a) => (e.key === "ArrowDown" ? (a + 1) % n : (a - 1 + n) % n));
    } else if (e.key === "Enter") {
      e.preventDefault();
      select(items[active]);
    }
  };

  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  return (
    <dialog
      ref={dialog}
      className="palette"
      aria-label="Search and create"
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="flex items-center gap-3 border-b border-line px-4">
        {mode.kind === "search" ? (
          <Search size={18} className="shrink-0 text-faint" aria-hidden />
        ) : (
          <button type="button" onClick={() => startMode({ kind: "search" })} aria-label="Back" className="icon-btn -ml-2 size-8">
            <ArrowLeft size={17} />
          </button>
        )}
        <input
          ref={input}
          value={query}
          onChange={(e) => {
            setPreset(null);
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          aria-label={placeholder}
          role={capturing ? undefined : "combobox"}
          aria-expanded={capturing ? undefined : items.length > 0}
          aria-controls={capturing ? undefined : listId}
          aria-activedescendant={!capturing && items[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          className="h-14 min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-faint focus-visible:outline-none"
        />
        <kbd className="hidden rounded-md border border-line px-1.5 py-0.5 text-[11px] text-faint sm:block">Esc</kbd>
      </div>

      {mode.kind === "timer-pick" && (
        <div className="space-y-2 border-b border-line px-4 py-3">
          <div role="radiogroup" aria-label="Length" className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 w-14 text-[12.5px] text-muted">Length</span>
            {[0, ...FOCUS_BLOCKS].map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={block === m}
                onClick={() => {
                  setBlock(m);
                  input.current?.focus();
                }}
                className={`min-h-8 cursor-pointer rounded-lg px-2.5 text-[13px] font-medium transition-colors ${block === m ? "bg-primary text-on-primary" : "bg-tint text-ink hover:bg-line"}`}
              >
                {m ? `${m} min focus` : "Free"}
              </button>
            ))}
          </div>
          {types.length > 0 && (
            <div role="radiogroup" aria-label="Work type" className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 w-14 text-[12.5px] text-muted">Type</span>
              {[{ id: "", name: "Auto", color: "" }, ...types].map((t) => (
                <button
                  key={t.id || "auto"}
                  type="button"
                  role="radio"
                  aria-checked={workTypeId === t.id}
                  onClick={() => {
                    setWorkTypeId(t.id);
                    input.current?.focus();
                  }}
                  className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors ${workTypeId === t.id ? "bg-ink text-paper" : "bg-tint text-ink hover:bg-line"}`}
                >
                  {t.color && <span aria-hidden className={`size-2 rounded-full ${typeColor(t.color)?.bg ?? ""}`} />}
                  {t.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {capturing ? (
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-[13px] text-muted">
          <span>
            {mode.kind === "lead" && "Adds a new lead to the pipeline."}
            {mode.kind === "task" && "Adds a task pinned to Today."}
            {mode.kind === "idea" && "Adds the idea to your content inbox."}
            {mode.kind === "note" && "Adds a note to its activity."}
          </span>
          <button type="button" onClick={submitCapture} disabled={!query.trim() || busy} className="btn btn-primary btn-sm">
            {busy ? "Saving…" : "Save"} <CornerDownLeft size={13} aria-hidden />
          </button>
        </div>
      ) : (
        <ul id={listId} role="listbox" aria-label="Results" className="max-h-[52vh] overflow-y-auto p-2">
          {items.length === 0 && <li className="px-3 py-6 text-center text-muted">Nothing matches “{query}”.</li>}
          {items.map((item, i) => {
            const header = item.first ? item.group : null;
            return (
              <li key={item.id} role="presentation">
                {header && <p className="px-3 pt-2.5 pb-1 text-[12px] font-medium text-faint">{header}</p>}
                <div
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => setActive(i)}
                  onClick={() => select(item)}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 ${i === active ? "bg-tint" : ""}`}
                >
                  <item.icon size={16} aria-hidden className={i === active ? "text-primary" : "text-faint"} />
                  <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
                  {item.hint && <span className="max-w-[45%] truncate text-[13px] text-muted">{item.hint}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-[12px] text-faint">
        <span><kbd className="font-sans">↑↓</kbd> move</span>
        <span><kbd className="font-sans">Enter</kbd> select</span>
        <span className="ml-auto"><kbd className="font-sans">Ctrl K</kbd> anywhere</span>
      </div>
    </dialog>
  );
}
