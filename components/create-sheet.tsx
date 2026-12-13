"use client";

import { useRouter } from "next/navigation";
import { FolderKanban, Lightbulb, ListPlus, MessageCircle, Play, Timer, UserPlus, Zap, type LucideIcon } from "lucide-react";
import { openPalette, type PaletteStart } from "./command-palette";
import { haptic } from "@/lib/haptics";
import { Modal } from "./ui/modal";

type Item = { label: string; sub: string; icon: LucideIcon; go: { href: string } | { palette: PaletteStart } };

const ITEMS: Item[] = [
  { label: "Task", sub: "Pinned to today", icon: ListPlus, go: { palette: "task" } },
  { label: "Quick lead", sub: "Name and contact", icon: Zap, go: { palette: "lead" } },
  { label: "Full lead", sub: "Budget, brief, source", icon: UserPlus, go: { href: "/leads/new" } },
  { label: "Follow-up", sub: "Who is waiting on you", icon: MessageCircle, go: { href: "/today#followups" } },
  { label: "Project", sub: "Yours or a client's", icon: FolderKanban, go: { href: "/projects?new=1" } },
  { label: "Content idea", sub: "Into the inbox", icon: Lightbulb, go: { palette: "idea" } },
  { label: "Timer", sub: "Track time now", icon: Play, go: { palette: "timer" } },
  { label: "Focus block", sub: "Deep work", icon: Timer, go: { palette: "focus" } },
];

/** What the tab bar's + makes: big thumb-sized tiles in a bottom sheet. */
export function CreateSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  return (
    <Modal open={open} onClose={onClose} title="Create">
      <ul className="grid grid-cols-2 gap-2.5 pb-[env(safe-area-inset-bottom)]">
        {ITEMS.map((it) => (
          <li key={it.label}>
            <button
              type="button"
              onClick={() => {
                haptic();
                onClose();
                if ("href" in it.go) router.push(it.go.href);
                else openPalette(it.go.palette);
              }}
              className="flex min-h-20 w-full cursor-pointer flex-col items-start gap-1.5 rounded-2xl border border-line bg-surface p-3.5 text-left transition-[background-color,border-color,scale] duration-150 hover:border-primary/40 active:scale-[0.97] active:bg-tint motion-reduce:active:scale-100"
            >
              <span aria-hidden className="flex size-9 items-center justify-center rounded-xl bg-tint text-primary">
                <it.icon size={19} />
              </span>
              <span className="text-[15px] leading-tight font-semibold">{it.label}</span>
              <span className="text-[12.5px] leading-tight text-muted">{it.sub}</span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
