"use client";

import Link from "next/link";
import { CalendarDays, Gift, Lock, LockOpen, PartyPopper, Ticket } from "lucide-react";
import type { SceneData } from "@/lib/scenes-context";
import { ClaudeLogo } from "@/components/brand/claude-logo";
import { CopyButton } from "@/components/ui/copy-button";
import { t } from "@/lib/i18n";

// The card Oli hands over in a scene (scene-stage.tsx). Oli sits on the card's
// corner, so each card's visual is a line from Oli to what it's about: Claude's
// real mark, a lock that closes, a meter that fills, a gift. Motion lives in
// globals.css (.scene-*) and becomes a fade under prefers-reduced-motion.

const CONFETTI = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2;
  return { x: `${Math.round(Math.cos(angle) * 40)}px`, y: `${Math.round(Math.sin(angle) * 40)}px`, r: `${i * 41}deg`, c: i % 3 === 0 ? "var(--color-due)" : i % 3 === 1 ? "var(--color-primary)" : "var(--color-good)" };
});

function Confetti() {
  return (
    <span className="face-confetti" aria-hidden>
      {CONFETTI.map((p, i) => (
        <i key={i} style={{ "--x": p.x, "--y": p.y, "--r": p.r, background: p.c, animationDelay: `${450 + i * 20}ms` } as React.CSSProperties} />
      ))}
    </span>
  );
}

/** Oli (on the corner) ── a pulse ──▶ the subject. */
function Link2({ children, tone = "accent" }: { children: React.ReactNode; tone?: "accent" | "plain" }) {
  return (
    <div className="scene-link" aria-hidden>
      <span className="scene-line">
        <i />
      </span>
      <span className={`scene-subject${tone === "plain" ? " is-plain" : ""}`}>{children}</span>
    </div>
  );
}

function Text({ eyebrow, title, body }: { eyebrow: string; title: string; body?: string }) {
  return (
    <div className="mt-3">
      <p className="text-[11.5px] font-semibold tracking-wide text-primary uppercase">{eyebrow}</p>
      <h2 id="scene-title" className="mt-0.5 font-display text-[17px] leading-snug font-semibold text-ink">
        {title}
      </h2>
      <p id="scene-body" className="mt-1 text-[13.5px] leading-relaxed text-muted">
        {body}
      </p>
    </div>
  );
}

function Primary({ href, onDone, children }: { href: string; onDone: () => void; children: React.ReactNode }) {
  return (
    <Link href={href} className="btn btn-primary btn-sm mt-3 w-full justify-center" onClick={onDone}>
      {children}
    </Link>
  );
}

export function SceneCard({ scene, onDone }: { scene: SceneData; onDone: () => void }) {
  switch (scene.id) {
    case "partner":
      return (
        <>
          <Link2>
            <PartyPopper size={22} />
            <Confetti />
          </Link2>
          <Text eyebrow={t("scenes.partner.eyebrow")} title={t("scenes.partner.title")} body={t("scenes.partner.body", { total: scene.total })} />
          <Primary href="/settings/commissions" onDone={onDone}>
            {t("scenes.partner.action")}
          </Primary>
        </>
      );
    case "offer":
      return (
        <>
          <Link2>
            <Gift size={22} />
            <Confetti />
          </Link2>
          <Text eyebrow={t("scenes.offer.eyebrow")} title={scene.text} body={scene.source} />
          <Primary href="/settings/plan" onDone={onDone}>
            {t("scenes.offer.action")}
          </Primary>
        </>
      );
    case "secure":
      return (
        <>
          <Link2>
            <span className="scene-lock">
              <LockOpen size={22} className="scene-lock-open" />
              <Lock size={22} className="scene-lock-shut" />
            </span>
          </Link2>
          <Text eyebrow={t("scenes.secure.eyebrow")} title={t("scenes.secure.title")} body={scene.google ? t("scenes.secure.bodyGoogle") : t("scenes.secure.body")} />
          <Primary href="/settings/security" onDone={onDone}>
            {t("scenes.secure.action")}
          </Primary>
        </>
      );
    case "limit":
      return (
        <>
          <div className="scene-link" aria-hidden>
            <span className="scene-meter">
              <span className="scene-meter-fill" style={{ "--pct": scene.pct } as React.CSSProperties} />
            </span>
            <span className="num ms-2 text-[12.5px] font-semibold text-ink">{Math.round(scene.pct * 100)}%</span>
          </div>
          <Text eyebrow={t("scenes.limit.eyebrow")} title={t(scene.limit === "projects" ? "scenes.limit.projects" : "scenes.limit.storage", { used: scene.used, max: scene.max })} body={t("scenes.limit.body")} />
          <Primary href="/settings/plan" onDone={onDone}>
            {t("scenes.limit.action")}
          </Primary>
        </>
      );
    case "connect": {
      const claude = scene.to === "claude";
      return (
        <>
          <Link2 tone="plain">{claude ? <ClaudeLogo size={26} /> : <CalendarDays size={22} className="text-primary" />}</Link2>
          <Text
            eyebrow={t("scenes.connect.eyebrow")}
            title={claude ? t("scenes.connect.claude") : t("scenes.connect.calendar")}
            body={claude ? t("scenes.connect.claudeBody") : t("scenes.connect.calendarBody")}
          />
          <Primary href={claude ? "/settings/claude" : "/settings/calendar"} onDone={onDone}>
            {t("scenes.connect.action")}
          </Primary>
        </>
      );
    }
    case "invite":
      return (
        <>
          <Link2>
            <Ticket size={22} />
          </Link2>
          <Text eyebrow={t("scenes.invite.eyebrow")} title={t("scenes.invite.title")} body={t("scenes.invite.body")} />
          <ul className="mt-2 space-y-0.5 text-[13px] font-medium text-ink">
            {scene.monthly > 0 && <li>{t(scene.monthly === 1 ? "scenes.invite.monthly" : "scenes.invite.monthlyMany", { n: scene.monthly })}</li>}
            {scene.yearly > 0 && <li>{t(scene.yearly === 1 ? "scenes.invite.yearlyOne" : "scenes.invite.yearly", { n: scene.yearly })}</li>}
          </ul>
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-line bg-tint px-2.5 py-1.5">
            <code className="min-w-0 flex-1 truncate text-[12px]">{scene.url}</code>
            <CopyButton value={scene.url} label={t("scenes.invite.copy")} />
          </div>
          <Primary href="/settings/referrals" onDone={onDone}>
            {t("scenes.invite.action")}
          </Primary>
        </>
      );
    case "feedback":
      // Drawn by the stage itself (components/feedback/feedback-form.tsx): it needs to know who opened it.
      return null;
  }
}
