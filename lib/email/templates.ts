// What each AliOS email says, as EmailContent for lib/email/layout.ts. Pure
// functions of their facts (no database), so tests and the preview script
// (scripts/email-preview.ts) build exactly what people receive.
//
// The buddy signs warm emails with the name the person gave it; people who
// haven't met it yet (sign-up, invites) get the default, Oli.

import { t } from "@/lib/i18n";
import { DEFAULT_BUDDY_NAME } from "@/lib/buddy/name";
import type { EmailContent } from "./layout";

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const eyebrow = (buddy: string) => t("emails.layout.eyebrow", { buddy });
const sign = (line: string, buddy: string) => ({ line, name: buddy });

export function verifyEmail(p: { name: string; url: string }): EmailContent {
  const buddy = DEFAULT_BUDDY_NAME;
  return {
    subject: t("emails.verify.subject"),
    preheader: t("emails.verify.preheader"),
    face: "smile",
    eyebrow: eyebrow(buddy),
    heading: t("emails.verify.heading", { name: firstName(p.name) }),
    blocks: [
      { kind: "text", text: t("emails.verify.intro", { buddy }) },
      { kind: "button", label: t("emails.verify.cta"), url: p.url },
      { kind: "small", text: t("emails.verify.note") },
    ],
    signoff: sign(t("emails.verify.signoff"), buddy),
    footer: t("emails.layout.footerSignup"),
  };
}

export function welcomeEmail(p: { name: string; buddy: string; url: (path: string) => string }): EmailContent {
  return {
    subject: t("emails.welcome.subject", { name: firstName(p.name) }),
    preheader: t("emails.welcome.preheader"),
    face: "hello",
    eyebrow: eyebrow(p.buddy),
    heading: t("emails.welcome.heading", { name: firstName(p.name) }),
    blocks: [
      { kind: "text", text: t("emails.welcome.intro") },
      { kind: "text", text: t("emails.welcome.stepsIntro") },
      {
        kind: "steps",
        steps: [
          { title: t("emails.welcome.leadTitle"), body: t("emails.welcome.leadBody"), url: p.url("/leads") },
          { title: t("emails.welcome.clientTitle"), body: t("emails.welcome.clientBody"), url: p.url("/clients") },
          { title: t("emails.welcome.todayTitle"), body: t("emails.welcome.todayBody"), url: p.url("/today") },
        ],
      },
      { kind: "button", label: t("emails.welcome.cta"), url: p.url("/") },
    ],
    signoff: sign(t("emails.welcome.signoff"), p.buddy),
    footer: t("emails.layout.footerAccount"),
  };
}

/** Security: factual, no sign-off; the buddy covers its eyes. */
export function resetEmail(p: { name: string; url: string }): EmailContent {
  return {
    subject: t("emails.reset.subject"),
    preheader: t("emails.reset.preheader"),
    face: "hands",
    eyebrow: t("emails.layout.eyebrowSecurity"),
    heading: t("emails.reset.heading"),
    blocks: [
      { kind: "text", text: t("emails.reset.intro", { name: firstName(p.name) }) },
      { kind: "button", label: t("emails.reset.cta"), url: p.url },
      { kind: "small", text: t("emails.reset.note") },
    ],
    footer: t("emails.layout.footerAccount"),
  };
}

/** Security: factual, no sign-off. */
export function googleLinkedEmail(p: { name: string; google: string; url: string }): EmailContent {
  return {
    subject: t("emails.googleLinked.subject"),
    preheader: t("emails.googleLinked.preheader"),
    face: "worried",
    eyebrow: t("emails.layout.eyebrowSecurity"),
    heading: t("emails.googleLinked.heading"),
    blocks: [
      { kind: "text", text: t("emails.googleLinked.intro", { name: firstName(p.name) }) },
      { kind: "rows", rows: [[t("emails.googleLinked.googleLabel"), p.google]] },
      { kind: "callout", text: t("emails.googleLinked.warning") },
      { kind: "button", label: t("emails.googleLinked.cta"), url: p.url },
    ],
    footer: t("emails.layout.footerAccount"),
  };
}

export function teamInviteEmail(p: { inviter: string; workspace: string; url: string; days: number }): EmailContent {
  const buddy = DEFAULT_BUDDY_NAME;
  const v = { inviter: p.inviter, workspace: p.workspace, days: p.days, buddy };
  return {
    subject: t("emails.invite.subject", v),
    preheader: t("emails.invite.preheader", v),
    face: "hello",
    eyebrow: eyebrow(buddy),
    heading: t("emails.invite.heading", v),
    blocks: [
      { kind: "text", text: t("emails.invite.intro", v) },
      { kind: "button", label: t("emails.invite.cta", v), url: p.url },
      { kind: "small", text: t("emails.invite.note", v) },
    ],
    signoff: sign(t("emails.invite.signoff"), buddy),
    footer: t("emails.layout.footerInvite"),
  };
}

export function platformInviteEmail(p: { url: string; date: string; offer: string | null }): EmailContent {
  const buddy = DEFAULT_BUDDY_NAME;
  return {
    subject: t("emails.platformInvite.subject"),
    preheader: t("emails.platformInvite.preheader"),
    face: "hello",
    eyebrow: eyebrow(buddy),
    heading: t("emails.platformInvite.heading"),
    blocks: [
      { kind: "text", text: t("emails.platformInvite.intro", { buddy }) },
      ...(p.offer ? [{ kind: "callout" as const, text: t("emails.platformInvite.offer", { offer: p.offer }) }] : []),
      { kind: "button", label: t("emails.platformInvite.cta"), url: p.url },
      { kind: "small", text: t("emails.platformInvite.note", { date: p.date }) },
    ],
    signoff: sign(t("emails.platformInvite.signoff"), buddy),
    footer: t("emails.layout.footerInvite"),
  };
}

/**
 * The invite for someone from the waitlist: the same link as any invite, but
 * it thanks them and shows what waiting earned them as a pass. Only what's
 * true: the 30-day trial (migration 0015), the founder price while its window
 * is open, and the admin's offer if one was chosen.
 */
export function waitlistInviteEmail(p: { email: string; url: string; date: string; offer: string | null; founder: { solo: string; pro: string; deadline: string } | null }): EmailContent {
  const buddy = DEFAULT_BUDDY_NAME;
  const items: { label: string; value: string; note?: string }[] = [{ label: t("emails.waitlist.trialLabel"), value: t("emails.waitlist.trialValue"), note: t("emails.waitlist.trialNote") }];
  if (p.founder) items.push({ label: t("emails.waitlist.founderLabel"), value: t("emails.waitlist.founderValue", p.founder), note: t("emails.waitlist.founderNote", p.founder) });
  if (p.offer) items.push({ label: t("emails.waitlist.offerLabel"), value: p.offer });
  items.push({ label: t("emails.waitlist.validLabel"), value: p.date });
  return {
    subject: t("emails.waitlist.subject"),
    preheader: t("emails.waitlist.preheader"),
    face: "stars",
    eyebrow: eyebrow(buddy),
    heading: t("emails.waitlist.heading"),
    blocks: [
      { kind: "text", text: t("emails.waitlist.intro", { buddy }) },
      { kind: "pass", title: t("emails.waitlist.passTitle"), holder: p.email, items },
      { kind: "button", label: t("emails.waitlist.cta"), url: p.url },
      { kind: "small", text: t("emails.waitlist.note") },
    ],
    signoff: sign(t("emails.waitlist.signoff"), buddy),
    footer: t("emails.layout.footerWaitlist"),
  };
}

export type LifecycleFacts = {
  kind: "trial-3d" | "trial-1d" | "founder-28dec" | "founder-31dec" | "locked";
  name: string;
  buddy: string;
  planUrl: string;
  /** The trial's last day, written out. */
  date: string;
  /** Founder prices and deadline; founderOpen says whether to mention them on trial emails. */
  prices: { solo: string; pro: string; deadline: string };
  founderOpen: boolean;
  /** Set for reminders people can stop; "locked" is about the account and always goes. */
  unsubscribeUrl?: string;
};

export function lifecycleEmail(f: LifecycleFacts): EmailContent {
  const name = firstName(f.name);
  const base = {
    eyebrow: eyebrow(f.buddy),
    footer: f.kind === "locked" ? t("emails.layout.footerAccount") : t("emails.layout.footerReminder"),
    signoff: sign(f.kind === "locked" ? t("emails.lifecycle.locked.signoff") : t("emails.lifecycle.signoff"), f.buddy),
    unsubscribe: f.unsubscribeUrl && f.kind !== "locked" ? { url: f.unsubscribeUrl, label: t("emails.layout.unsubscribe") } : undefined,
  };
  const cta = { kind: "button" as const, label: t("emails.lifecycle.cta"), url: f.planUrl };
  const founderLine = f.founderOpen ? [{ kind: "callout" as const, text: t("emails.lifecycle.founderLine", f.prices) }] : [];
  switch (f.kind) {
    case "trial-3d":
      return {
        ...base,
        subject: t("emails.lifecycle.trial3d.subject"),
        preheader: t("emails.lifecycle.trial3d.preheader"),
        face: "smile",
        heading: t("emails.lifecycle.trial3d.heading", { date: f.date }),
        blocks: [{ kind: "text", text: t("emails.lifecycle.trial3d.body", { name }) }, ...founderLine, cta],
      };
    case "trial-1d":
      return {
        ...base,
        subject: t("emails.lifecycle.trial1d.subject"),
        preheader: t("emails.lifecycle.trial1d.preheader"),
        face: "smile",
        heading: t("emails.lifecycle.trial1d.heading"),
        blocks: [{ kind: "text", text: t("emails.lifecycle.trial1d.body", { name, date: f.date }) }, ...founderLine, cta],
      };
    case "founder-28dec":
      return {
        ...base,
        subject: t("emails.lifecycle.founder28.subject"),
        preheader: t("emails.lifecycle.founder28.preheader", f.prices),
        face: "wink",
        heading: t("emails.lifecycle.founder28.heading"),
        blocks: [
          { kind: "text", text: t("emails.lifecycle.founder28.body", { name, deadline: f.prices.deadline }) },
          { kind: "callout", text: t("emails.lifecycle.founder28.price", f.prices) },
          cta,
        ],
      };
    case "founder-31dec":
      return {
        ...base,
        subject: t("emails.lifecycle.founder31.subject"),
        preheader: t("emails.lifecycle.founder31.preheader"),
        face: "wink",
        heading: t("emails.lifecycle.founder31.heading"),
        blocks: [{ kind: "text", text: t("emails.lifecycle.founder31.body", { name }) }, { kind: "callout", text: t("emails.lifecycle.founder31.price", f.prices) }, cta],
      };
    case "locked":
      return {
        ...base,
        subject: t("emails.lifecycle.locked.subject"),
        preheader: t("emails.lifecycle.locked.preheader"),
        face: "worried",
        heading: t("emails.lifecycle.locked.heading"),
        blocks: [{ kind: "text", text: t("emails.lifecycle.locked.body", { name }) }, cta],
      };
  }
}

export type PaymentFacts = {
  name: string;
  buddy: string;
  ref: string;
  plan: string;
  seats: number;
  /** "Monthly" or "Yearly", already written out. */
  billing: string;
  amount: string;
  paidOn: string;
  method: "manual" | "card";
  reason: string;
  planUrl: string;
};

export function paymentApprovedEmail(p: PaymentFacts): EmailContent {
  const name = firstName(p.name);
  return {
    subject: t("emails.payment.approvedSubject"),
    preheader: t("emails.payment.approvedPreheader", { plan: p.plan }),
    face: "stars",
    eyebrow: eyebrow(p.buddy),
    heading: t("emails.payment.approvedHeading"),
    blocks: [
      { kind: "text", text: t("emails.payment.approvedBody", { name, plan: p.plan }) },
      {
        kind: "rows",
        title: t("emails.payment.receipt"),
        rows: [
          [t("emails.payment.order"), p.ref],
          [t("emails.payment.plan"), p.seats > 1 ? t("emails.payment.seats", { plan: p.plan, seats: p.seats }) : p.plan],
          [t("emails.payment.billing"), p.billing],
          [t("emails.payment.paidOn"), p.paidOn],
          [t("emails.payment.method"), p.method === "card" ? t("emails.payment.methodCard") : t("emails.payment.methodManual")],
          [t("emails.payment.amount"), p.amount],
        ],
      },
      { kind: "button", label: t("emails.payment.approvedCta"), url: p.planUrl },
    ],
    signoff: sign(t("emails.payment.approvedSignoff"), p.buddy),
    footer: t("emails.layout.footerAccount"),
  };
}

export function paymentRejectedEmail(p: PaymentFacts): EmailContent {
  return {
    subject: t("emails.payment.rejectedSubject"),
    preheader: t("emails.payment.rejectedPreheader"),
    face: "worried",
    eyebrow: eyebrow(p.buddy),
    heading: t("emails.payment.rejectedHeading"),
    blocks: [
      { kind: "text", text: t("emails.payment.rejectedBody", { name: firstName(p.name), amount: p.amount, ref: p.ref }) },
      { kind: "callout", text: p.reason },
      { kind: "text", text: t("emails.payment.rejectedNext") },
      { kind: "button", label: t("emails.payment.rejectedCta"), url: p.planUrl },
    ],
    signoff: sign(t("emails.payment.rejectedSignoff"), p.buddy),
    footer: t("emails.layout.footerAccount"),
  };
}
