import type { ReactNode } from "react";
import { Mail, MessageCircle, Phone } from "lucide-react";

const chip =
  "inline-flex min-h-9 max-md:hidden items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[13px] font-medium text-ink transition-colors hover:border-primary hover:text-primary";

/** Email, WhatsApp and call, as one tap each. Renders only what the client has. */
export function ContactChips({ email, phone, whatsapp }: { email?: string | null; phone?: string | null; whatsapp?: string | null }) {
  const wa = whatsapp?.replace(/[^\d]/g, "");
  if (!email && !phone && !wa) return null;
  return (
    <>
      {email && (
        <a href={`mailto:${email}`} className={chip}>
          <Mail size={14} aria-hidden /> Email
        </a>
      )}
      {wa && (
        <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className={chip}>
          <MessageCircle size={14} aria-hidden /> WhatsApp<span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
      {phone && (
        <a href={`tel:${phone}`} className={chip}>
          <Phone size={14} aria-hidden /> Call
        </a>
      )}
    </>
  );
}

/** One tile of the phone action row: a round tinted icon over its label, as in iOS Contacts. */
export const actionTile =
  "flex min-h-[60px] flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-[14px] bg-surface text-[12.5px] font-medium text-primary transition-[background-color,scale] active:scale-95 active:bg-sunken";

/**
 * Phones: Call, WhatsApp and Email as a row of tiles under the record's
 * title (like a contact card), plus any action passed in (Followed up).
 * Hidden from `md` up, where the chips do it.
 */
export function ContactBar({ email, phone, whatsapp, children }: { email?: string | null; phone?: string | null; whatsapp?: string | null; children?: ReactNode }) {
  const wa = whatsapp?.replace(/[^\d]/g, "");
  if (!email && !phone && !wa && !children) return null;
  return (
    <div className="mt-4 flex w-full basis-full gap-2 md:hidden">
      {phone && (
        <a href={`tel:${phone}`} className={actionTile}>
          <Phone size={21} aria-hidden /> Call
        </a>
      )}
      {wa && (
        <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className={actionTile}>
          <MessageCircle size={21} aria-hidden /> WhatsApp<span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
      {email && (
        <a href={`mailto:${email}`} className={actionTile}>
          <Mail size={21} aria-hidden /> Email
        </a>
      )}
      {children}
    </div>
  );
}
