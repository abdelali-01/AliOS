"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, GripVertical, Lock, RotateCcw, X } from "lucide-react";
import { t } from "@/lib/i18n";
import { applySidebarPrefs, LOCKED_ITEMS, type NavGroup, type SidebarPrefs } from "@/lib/nav";
import { resetSidebarPrefs, saveSidebarPrefs } from "@/app/actions/sidebar";
import { NAV_ICONS } from "./nav-icons";
import { useToast } from "./ui/toaster";

export const CUSTOMIZE_EVENT = "alios:customize-sidebar";

/** Opens the sidebar's customize panel (the profile menu, Settings → Appearance, the tour's last stop). */
export function customizeSidebar() {
  window.dispatchEvent(new Event(CUSTOMIZE_EVENT));
}

const same = (a: SidebarPrefs, b: SidebarPrefs) => JSON.stringify({ h: [...(a.hidden ?? [])].sort(), o: a.order ?? {} }) === JSON.stringify({ h: [...(b.hidden ?? [])].sort(), o: b.order ?? {} });

/**
 * Customize your sidebar: a panel of its own, with room for every page's full
 * name. Switch a page off to hide it, drag (or its arrows, or Alt+arrows) to
 * reorder within its group. The real sidebar behind follows along as a
 * preview; Save keeps it, Cancel puts it back. Only this person's sidebar
 * changes, Home always stays, and hidden pages are still found with Ctrl K.
 */
export function SidebarCustomize({
  open,
  groups,
  saved,
  prefs,
  onChange,
  onClose,
}: {
  open: boolean;
  groups: NavGroup[];
  saved: SidebarPrefs;
  prefs: SidebarPrefs;
  onChange: (p: SidebarPrefs) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [pending, run] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [confirming, setConfirming] = useState(false);
  const dirty = !same(prefs, saved);
  const isDefault = !(prefs.hidden?.length || Object.keys(prefs.order ?? {}).length);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // Everything, in their order, hidden ones included: that's what they edit.
  const ordered = applySidebarPrefs(groups, { order: prefs.order });
  const hidden = new Set(prefs.hidden ?? []);
  const shownCount = ordered.flatMap((g) => g.items).filter((i) => !hidden.has(i.href)).length;

  const move = (g: NavGroup, from: number, to: number) => {
    if (to < 0 || to >= g.items.length || from === to) return;
    const hrefs = g.items.map((i) => i.href);
    const [it] = hrefs.splice(from, 1);
    hrefs.splice(to, 0, it);
    onChange({ ...prefs, order: { ...prefs.order, [g.id]: hrefs } });
    const item = g.items[from];
    setAnnounce(t("sidebarPrefs.moved", { page: t(item.label), n: to + 1, group: g.label ? t(g.label) : "" }));
  };
  const toggle = (href: string) => {
    const next = new Set(hidden);
    if (next.has(href)) next.delete(href);
    else next.add(href);
    onChange({ ...prefs, hidden: [...next] });
  };

  const cancel = () => {
    onChange(saved);
    setConfirming(false);
    onClose();
  };
  const tryClose = () => (dirty ? setConfirming(true) : onClose());

  const save = () =>
    run(async () => {
      try {
        onChange(await saveSidebarPrefs(prefs));
        toast({ title: t("sidebarPrefs.saved") });
        onClose();
        router.refresh();
      } catch {
        toast({ title: t("sidebarPrefs.failed"), tone: "error" });
      }
    });
  const reset = () =>
    run(async () => {
      await resetSidebarPrefs();
      onChange({});
      toast({ title: t("sidebarPrefs.resetDone") });
      onClose();
      router.refresh();
    });

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        tryClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) tryClose();
      }}
      className="side-sheet"
    >
      {open && (
        <div className="flex h-full flex-col">
          <header className="flex shrink-0 items-start gap-3 border-b border-line px-6 pt-5 pb-4">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="font-display text-[19px] font-semibold tracking-[-0.01em]">
                {t("sidebarPrefs.title")}
              </h2>
              <p className="mt-1 text-[13.5px] leading-snug text-muted">{t("sidebarPrefs.subtitle")}</p>
            </div>
            <button type="button" onClick={tryClose} className="icon-btn -mt-1 -mr-2" aria-label={t("sidebarPrefs.close")}>
              <X size={18} aria-hidden />
            </button>
          </header>

          <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4">
            <p className="sr-only" aria-live="polite">
              {announce}
            </p>
            {ordered.map((g) => (
              <section key={g.id} className="mb-5 last:mb-0" aria-label={g.label ? t(g.label) : t("sidebarPrefs.main")}>
                <h3 className="mb-1.5 px-2 text-[11.5px] font-semibold tracking-[0.08em] text-muted uppercase">{g.label ? t(g.label) : t("sidebarPrefs.main")}</h3>
                <ul className="overflow-hidden rounded-xl border border-line">
                  {g.items.map((item, i) => {
                    const Icon = NAV_ICONS[item.icon];
                    const label = t(item.label);
                    const locked = LOCKED_ITEMS.includes(item.href);
                    const off = hidden.has(item.href);
                    const switchId = `sb-${g.id}-${i}`;
                    return (
                      <li
                        key={item.href}
                        tabIndex={-1}
                        data-dragging={dragging === item.href || undefined}
                        className="sidebar-edit-row group/row flex min-h-14 items-center gap-3 border-b border-line bg-surface px-2 last:border-b-0 data-[dragging]:opacity-50"
                        draggable={!pending}
                        onDragStart={(e) => {
                          setDragging(item.href);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => setDragging(null)}
                        onDragOver={(e) => {
                          const from = g.items.findIndex((x) => x.href === dragging);
                          if (from === -1) return;
                          e.preventDefault();
                          if (from !== i) move(g, from, i);
                        }}
                        onKeyDown={(e) => {
                          if (!e.altKey) return;
                          if (e.key === "ArrowUp") {
                            e.preventDefault();
                            move(g, i, i - 1);
                          } else if (e.key === "ArrowDown") {
                            e.preventDefault();
                            move(g, i, i + 1);
                          }
                        }}
                      >
                        <span className="flex size-8 shrink-0 cursor-grab items-center justify-center rounded-md text-faint group-hover/row:text-muted active:cursor-grabbing" title={t("sidebarPrefs.drag", { page: label })} aria-hidden>
                          <GripVertical size={16} />
                        </span>
                        <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${off ? "bg-sunken text-faint" : "bg-tint text-primary"}`} aria-hidden>
                          <Icon size={18} />
                        </span>
                        <label htmlFor={locked ? undefined : switchId} className="min-w-0 flex-1 cursor-pointer py-2">
                          <span className={`block text-[14.5px] font-medium ${off ? "text-muted" : ""}`}>{label}</span>
                          {(off || locked) && <span className="block text-[12.5px] text-faint">{locked ? t("sidebarPrefs.alwaysShownShort") : t("sidebarPrefs.hiddenHint")}</span>}
                        </label>
                        <span className="flex shrink-0 items-center">
                          <button type="button" className="icon-btn size-9 text-muted hover:text-ink disabled:opacity-25" onClick={() => move(g, i, i - 1)} disabled={i === 0 || pending} aria-label={t("sidebarPrefs.up", { page: label })} title={t("sidebarPrefs.upShort")}>
                            <ArrowUp size={16} aria-hidden />
                          </button>
                          <button type="button" className="icon-btn size-9 text-muted hover:text-ink disabled:opacity-25" onClick={() => move(g, i, i + 1)} disabled={i === g.items.length - 1 || pending} aria-label={t("sidebarPrefs.down", { page: label })} title={t("sidebarPrefs.downShort")}>
                            <ArrowDown size={16} aria-hidden />
                          </button>
                        </span>
                        {locked ? (
                          <span className="flex w-11 shrink-0 justify-center text-faint" title={t("sidebarPrefs.alwaysShown", { page: label })}>
                            <Lock size={15} aria-hidden />
                            <span className="sr-only">{t("sidebarPrefs.alwaysShown", { page: label })}</span>
                          </span>
                        ) : (
                          <input
                            id={switchId}
                            type="checkbox"
                            role="switch"
                            className="switch shrink-0"
                            checked={!off}
                            onChange={() => toggle(item.href)}
                            disabled={pending}
                            aria-label={t("sidebarPrefs.show", { page: label })}
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>

          {/* Always in view: what you can do with what you changed. */}
          <footer className="shrink-0 border-t border-line bg-surface px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {confirming ? (
              <div className="flex flex-wrap items-center gap-2" role="alertdialog" aria-label={t("sidebarPrefs.discardTitle")}>
                <p className="min-w-0 flex-1 text-[14px] font-medium">{t("sidebarPrefs.discardTitle")}</p>
                <button type="button" className="btn btn-sm" onClick={() => setConfirming(false)}>
                  {t("sidebarPrefs.keepEditing")}
                </button>
                <button type="button" className="btn btn-sm btn-danger" onClick={cancel}>
                  {t("sidebarPrefs.discard")}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button type="button" onClick={reset} disabled={pending || (isDefault && !Object.keys(saved.order ?? {}).length && !saved.hidden?.length)} className="btn btn-ghost btn-sm -ml-2 text-muted">
                  <RotateCcw size={14} aria-hidden /> {t("sidebarPrefs.reset")}
                </button>
                <span className="num flex-1 truncate text-right text-[12.5px] text-muted max-sm:hidden">{t("sidebarPrefs.count", { n: shownCount })}</span>
                <button type="button" onClick={cancel} disabled={pending} className="btn btn-sm">
                  {t("sidebarPrefs.cancel")}
                </button>
                <button type="button" onClick={save} disabled={pending || !dirty} className="btn btn-primary btn-sm min-w-20 justify-center" aria-busy={pending}>
                  {pending ? t("sidebarPrefs.saving") : t("sidebarPrefs.save")}
                </button>
              </div>
            )}
          </footer>
        </div>
      )}
    </dialog>
  );
}
