import type { Settings } from "@/lib/db/schema";
import { isLogoImage } from "@/lib/blocks";
import { t } from "@/lib/i18n";

type Profile = Omit<Settings, "workspaceId" | "updatedAt">;

export function Letterhead({ profile, fallbackName, fallbackEmail }: { profile: Profile; fallbackName: string; fallbackEmail: string }) {
  const name = profile.businessName || fallbackName;
  const contact = [profile.email || fallbackEmail, profile.phone, profile.website].filter(Boolean);
  return (
    <header className="mb-10 flex items-start justify-between gap-6 border-b-2 pb-5" style={{ borderColor: profile.brandColor }}>
      <div className="flex items-center gap-4">
        {/* The workspace's logo (P4.1). A data URL from settings, so a plain <img>. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {isLogoImage(profile.logo) && <img src={profile.logo} alt={t("branding.logoAlt", { name })} className="max-h-14 max-w-[160px] object-contain" />}
        <div>
          <p className="font-display text-2xl font-semibold" style={{ color: profile.brandColor }}>{name}</p>
          {profile.tagline && <p className="text-[13px] text-muted">{profile.tagline}</p>}
        </div>
      </div>
      <div className="text-right text-[12px] leading-relaxed text-muted">
        {profile.address && <p className="whitespace-pre-line">{profile.address}</p>}
        {contact.map((c) => <p key={c}>{c}</p>)}
      </div>
    </header>
  );
}

export function LegalFooter({ profile }: { profile: Profile }) {
  if (!profile.legalIds && !profile.invoiceFooter) return null;
  return (
    <footer className="mt-12 border-t border-line pt-3 text-center text-[11px] leading-relaxed text-faint">
      {profile.legalIds && <p className="whitespace-pre-line">{profile.legalIds}</p>}
      {profile.invoiceFooter && <p className="whitespace-pre-line">{profile.invoiceFooter}</p>}
    </footer>
  );
}
