import {
  Bookmark,
  CalendarCheck,
  CirclePlay,
  Download,
  ExternalLink,
  Forward,
  Link2,
  MessageCircle,
  MessageSquareText,
  Send,
  Share2,
  Sparkles,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { ctaType } from "@/lib/content";

const ICON: Record<string, LucideIcon> = {
  comment_keyword: MessageSquareText,
  dm: Send,
  follow: UserPlus,
  save: Bookmark,
  share: Share2,
  send_to_friend: Forward,
  comment: MessageCircle,
  link_in_bio: Link2,
  visit_link: ExternalLink,
  download: Download,
  book_call: CalendarCheck,
  watch_next: CirclePlay,
  custom: Sparkles,
};

export function CtaIcon({ type, size = 15, className }: { type: string; size?: number; className?: string }) {
  const Icon = ICON[type] ?? Sparkles;
  return <Icon size={size} aria-hidden className={className} />;
}

/** A small chip naming a CTA: its icon, short label and keyword. */
export function CtaChip({ type, keyword }: { type: string; keyword?: string | null }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-tint px-2 text-[11.5px] leading-5 font-medium text-ink">
      <CtaIcon type={type} size={12} className="shrink-0 text-primary" />
      <span className="truncate">{keyword ? `“${keyword}”` : ctaType(type).short}</span>
    </span>
  );
}
