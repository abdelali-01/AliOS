import { Check, ShieldCheck } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Toaster } from "@/components/ui/toaster";
import { t } from "@/lib/i18n";
import { GiantFace } from "@/components/illustrations/giant-face";

const POINTS = ["auth.panel.point1", "auth.panel.point2", "auth.panel.point3"] as const;

const GLIMPSE = [
  ["auth.panel.cardLeads", "12", "w-3/4"],
  ["auth.panel.cardPaid", "8", "w-1/2"],
  ["auth.panel.cardDue", "3", "w-1/4"],
] as const;

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-dvh bg-paper lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:p-3">
      {/* The brand panel stays put while a long form (2FA setup) scrolls beside it. */}
      <aside className="relative hidden bg-frame overflow-hidden rounded-[22px] text-frame-ink lg:sticky lg:top-3 lg:flex lg:h-[calc(100dvh-1.5rem)] lg:flex-col lg:justify-between lg:p-12 xl:p-14">
        {/* Light from the top corner, the giant face, and a fade at the foot. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_70%_at_0%_0%,rgb(255_255_255/0.16),transparent_60%)]" />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-linear-to-t from-black/25 to-transparent" />
        <GiantFace />

        <BrandMark className="relative text-[26px]" size={40} />

        <div className="relative max-w-lg">
          <p className="font-display text-[44px] leading-[1.02] font-semibold tracking-[-0.035em] xl:text-[52px]">
            {t("auth.panel.headline")}
          </p>
          <p className="mt-5 max-w-md text-[15.5px] leading-relaxed text-frame-muted">{t("auth.panel.body")}</p>
          <ul className="mt-8 space-y-3">
            {POINTS.map((key) => (
              <li key={key} className="flex items-start gap-3 text-[14.5px]">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/25">
                  <Check size={12} strokeWidth={3} aria-hidden />
                </span>
                {t(key)}
              </li>
            ))}
          </ul>

          {/* A glimpse of the product: decorative, so screen readers skip it. */}
          <div aria-hidden className="mt-10 max-w-sm rounded-2xl bg-white/10 p-4 ring-1 ring-white/20 backdrop-blur-md">
            <div className="flex items-center justify-between text-[12.5px] text-frame-muted">
              <span className="font-medium">{t("auth.panel.cardTitle")}</span>
              <span className="flex gap-1">
                <span className="size-1.5 rounded-full bg-white/50" />
                <span className="size-1.5 rounded-full bg-white/30" />
                <span className="size-1.5 rounded-full bg-white/30" />
              </span>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {GLIMPSE.map(([key, value, bar]) => (
                <div key={key} className="rounded-xl bg-white/10 px-3 py-2.5">
                  <p className="text-[11.5px] leading-tight text-balance text-frame-muted">{t(key)}</p>
                  <p className="mt-0.5 font-display text-[22px] leading-none font-semibold">{value}</p>
                  <div className="mt-2 h-1 rounded-full bg-white/15">
                    <div className={`h-1 rounded-full bg-white/70 ${bar}`} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <p className="relative flex items-center gap-2 text-[13px] text-frame-muted">
          <ShieldCheck size={15} aria-hidden /> {t("auth.panel.security")}
        </p>
      </aside>

      <div className="relative flex min-w-0 flex-col">
        {/* Small screens keep the brand as a slim band instead of the panel. */}
        <div className="flex items-center bg-frame px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-4 text-frame-ink lg:hidden">
          <BrandMark />
        </div>
        <div className="flex justify-end px-5 pt-4 lg:px-8 lg:pt-5">
          <ThemeToggle tone="surface" />
        </div>
        <main className="flex flex-1 items-center justify-center px-5 pt-6 pb-16 sm:px-8">
          <div className="w-full max-w-95">
            {/* Forms here confirm things (a link was sent) with a toast. */}
            <Toaster>{children}</Toaster>
          </div>
        </main>
      </div>
    </div>
  );
}
