// The one look every AliOS email has (docs/ux-rules.md §22): a white card on
// lilac paper, an indigo band with Oli's face for this email, one heading, short
// paragraphs, at most one button, Oli's sign-off on warm emails, and a footer
// saying why it came. Each email is a typed EmailContent; renderEmail turns it
// into table HTML that holds up in Gmail, Outlook and Apple Mail, and into the
// plain-text part from the same content, so the two never drift apart.

import { t } from "@/lib/i18n";
import type { FaceName } from "./faces";

export type Block =
  /** A paragraph. Line breaks are kept. */
  | { kind: "text"; text: string }
  /** The email's one main action. The link is printed under it too. */
  | { kind: "button"; label: string; url: string }
  /** Label and value pairs, like a receipt. */
  | { kind: "rows"; title?: string; rows: [string, string][] }
  /** Numbered first steps, each a link. */
  | { kind: "steps"; steps: { title: string; body: string; url: string }[] }
  /** Something quoted or worth stopping on: a reason, a deadline. */
  | { kind: "callout"; text: string }
  /** Small print under the rest. */
  | { kind: "small"; text: string }
  /** A ticket-like card: what someone gets, under a title and who it's for (the waitlist's early access pass). */
  | { kind: "pass"; title: string; holder: string; items: { label: string; value: string; note?: string }[] };

export type EmailContent = {
  subject: string;
  /** The line inboxes show after the subject. */
  preheader: string;
  face: FaceName;
  /** Small line under the face in the band, like "Oli, from AliOS". */
  eyebrow: string;
  heading: string;
  blocks: Block[];
  /** Warm emails end with the buddy's sign-off; security emails don't. */
  signoff?: { line: string; name: string };
  /** Why this email came. */
  footer: string;
  /** Emails people can stop (lifecycle): the link, also sent as List-Unsubscribe. */
  unsubscribe?: { url: string; label: string };
};

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  /** Set when images are inlined (renderEmail with images: "inline"). */
  attachments?: { filename: string; path: string; contentId: string }[];
};

type Options = {
  /** "url" (default): images load from APP_URL/email. "inline": attached by Content-ID, for test sends before the images are deployed. */
  images?: "url" | "inline";
  /** One-click unsubscribe endpoint (RFC 8058), when content.unsubscribe is set. */
  oneClickUrl?: string;
};

// ——— Brand ———

const C = {
  paper: "#f5f3fd",
  card: "#ffffff",
  band: "#4f46e5",
  bandSoft: "#e4e1fc",
  bandSoftLine: "#c9c4f5",
  ink: "#0f0e1a",
  body: "#3d3b52",
  muted: "#6b6880",
  line: "#ece9fb",
  soft: "#f5f3fd",
  link: "#4f46e5",
};
// Single quotes only: these go inside style="…" attributes.
const SANS = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;
const DISPLAY = `'Bricolage Grotesque', ${SANS}`;

export function appUrl(path = "/") {
  return new URL(path, process.env.APP_URL || "http://localhost:3000").toString();
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const lines = (s: string) => esc(s).replace(/\n/g, "<br>");

// ——— HTML ———

function blockHtml(b: Block): string {
  switch (b.kind) {
    case "text":
      return `<p class="e-body" style="margin:0 0 18px;font:400 16px/1.6 ${SANS};color:${C.body};">${lines(b.text)}</p>`;
    case "button": {
      const url = esc(b.url);
      const label = esc(b.label);
      return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 14px;"><tr><td align="left">
<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}" style="height:50px;v-text-anchor:middle;width:280px;" arcsize="24%" stroke="f" fillcolor="${C.band}"><w:anchorlock/><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;">${label}</center></v:roundrect><![endif]-->
<!--[if !mso]><!--><a href="${url}" class="e-btn" style="display:inline-block;background:${C.band};color:#ffffff;font:700 16px/1 ${SANS};text-decoration:none;padding:17px 28px;border-radius:12px;mso-hide:all;">${label}&nbsp;&rarr;</a><!--<![endif]-->
</td></tr></table>
<p class="e-muted" style="margin:0 0 22px;font:400 13px/1.5 ${SANS};color:${C.muted};word-break:break-all;">${esc(t("emails.layout.orOpen"))} <a href="${url}" style="color:${C.link};">${url}</a></p>`;
    }
    case "rows":
      return `${b.title ? `<p class="e-ink" style="margin:6px 0 10px;font:700 13px/1.4 ${SANS};letter-spacing:.06em;text-transform:uppercase;color:${C.muted};">${esc(b.title)}</p>` : ""}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="e-soft" style="margin:0 0 22px;background:${C.soft};border-radius:12px;">${b.rows
        .map(
          ([k, v], i) =>
            `<tr><td style="padding:${i ? "10px" : "16px"} 18px ${i === b.rows.length - 1 ? "16px" : "10px"};font:400 14px/1.4 ${SANS};color:${C.muted};${i ? `border-top:1px solid ${C.line};` : ""}" class="e-muted e-rule">${esc(k)}</td><td align="right" style="padding:${i ? "10px" : "16px"} 18px ${i === b.rows.length - 1 ? "16px" : "10px"};font:600 14px/1.4 ${SANS};color:${C.ink};${i ? `border-top:1px solid ${C.line};` : ""}" class="e-ink e-rule">${esc(v)}</td></tr>`,
        )
        .join("")}</table>`;
    case "steps":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 18px;">${b.steps
        .map(
          (s, i) =>
            `<tr><td valign="top" width="40" style="padding:0 0 16px;"><div class="e-num" style="width:28px;height:28px;border-radius:9px;background:${C.line};color:${C.band};font:800 14px/28px ${SANS};text-align:center;">${i + 1}</div></td><td valign="top" style="padding:2px 0 16px;"><a href="${esc(s.url)}" class="e-link" style="font:700 16px/1.4 ${SANS};color:${C.ink};text-decoration:none;">${esc(s.title)} <span style="color:${C.link};">&rarr;</span></a><div class="e-body" style="font:400 14px/1.5 ${SANS};color:${C.body};margin-top:2px;">${lines(s.body)}</div></td></tr>`,
        )
        .join("")}</table>`;
    case "callout":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr><td class="e-soft" style="background:${C.soft};border-left:4px solid ${C.band};border-radius:4px 12px 12px 4px;padding:14px 18px;font:500 15px/1.55 ${SANS};color:${C.ink};"><span class="e-ink">${lines(b.text)}</span></td></tr></table>`;
    case "small":
      return `<p class="e-muted" style="margin:0 0 14px;font:400 13px/1.55 ${SANS};color:${C.muted};">${lines(b.text)}</p>`;
    case "pass":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="e-soft" style="margin:4px 0 24px;background:${C.soft};border:2px dashed ${C.bandSoftLine};border-radius:16px;">
<tr><td class="e-rule" style="padding:16px 20px 14px;border-bottom:2px dashed ${C.bandSoftLine};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td class="e-pass-title" style="font:800 12px/1.4 ${SANS};letter-spacing:.12em;text-transform:uppercase;color:${C.band};">${esc(b.title)}</td>
<td align="right" class="e-muted" style="font:400 12px/1.4 ${SANS};color:${C.muted};">${esc(b.holder)}</td>
</tr></table></td></tr>
${b.items
  .map(
    (it, i) =>
      `<tr><td style="padding:${i ? "4px" : "16px"} 20px ${i === b.items.length - 1 ? "18px" : "12px"};"><div class="e-muted" style="font:400 13px/1.4 ${SANS};color:${C.muted};">${esc(it.label)}</div><div class="e-ink" style="font:800 19px/1.35 ${DISPLAY};letter-spacing:-.01em;color:${C.ink};">${esc(it.value)}</div>${it.note ? `<div class="e-body" style="font:400 13px/1.45 ${SANS};color:${C.body};margin-top:2px;">${esc(it.note)}</div>` : ""}</td></tr>`,
  )
  .join("")}
</table>`;
  }
}

const DARK_CSS = `
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  @media (max-width: 600px) {
    .e-pad { padding-left: 24px !important; padding-right: 24px !important; }
    .e-h1 { font-size: 24px !important; }
  }
  @media (prefers-color-scheme: dark) {
    .e-paper { background: #0f0e1a !important; }
    .e-card { background: #1a1830 !important; }
    .e-band { background: #2a2580 !important; }
    .e-ink, .e-h1, .e-link { color: #f5f3fd !important; }
    .e-body { color: #d6d3ea !important; }
    .e-muted { color: #a5a1c4 !important; }
    .e-soft { background: #231f40 !important; }
    .e-rule { border-color: #2f2b52 !important; }
    .e-num { background: #2f2b52 !important; color: #c9c4f5 !important; }
    .e-pass-title { color: #c9c4f5 !important; }
    .e-btn { background: #6d66f0 !important; }
    .e-foot a, .e-muted a { color: #c9c4f5 !important; }
  }`;

/** The footer's mark: the logo face (indigo tile, reads on light and dark) beside "AliOS" as live text, so no wordmark image is needed. */
const LOGO_FACE = "oli-smile-color";

function faceSrc(name: string, opts: Options) {
  return opts.images === "inline" ? `cid:${name}` : appUrl(`/email/${name}.png`);
}

function toHtml(c: EmailContent, opts: Options) {
  const face = `oli-${c.face}`;
  const sign = c.signoff
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:10px 0 0;"><tr><td valign="middle" width="52"><img src="${faceSrc(`${face}-color`, opts)}" width="40" height="40" alt="" style="display:block;border:0;"></td><td valign="middle"><div class="e-body" style="font:400 15px/1.4 ${SANS};color:${C.body};">${lines(c.signoff.line)}</div><div class="e-ink" style="font:800 16px/1.4 ${DISPLAY};color:${C.ink};">${esc(c.signoff.name)}</div></td></tr></table>`
    : "";
  const unsub = c.unsubscribe ? ` <a href="${esc(c.unsubscribe.url)}" style="color:${C.muted};text-decoration:underline;">${esc(c.unsubscribe.label)}</a>` : "";
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(c.subject)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>${DARK_CSS}</style>
</head>
<body class="e-paper" style="margin:0;padding:0;background:${C.paper};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${esc(c.preheader)}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="e-paper" style="background:${C.paper};">
<tr><td align="center" style="padding:32px 12px 40px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td class="e-card" style="background:${C.card};border-radius:20px;overflow:hidden;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td align="center" class="e-band" bgcolor="${C.band}" style="background:${C.band};padding:34px 24px 26px;border-radius:20px 20px 0 0;">
<img src="${faceSrc(face, opts)}" width="88" height="88" alt="${esc(c.eyebrow)}" style="display:block;border:0;margin:0 auto;">
<div style="margin-top:12px;font:600 13px/1.4 ${SANS};letter-spacing:.04em;color:${C.bandSoft};">${esc(c.eyebrow)}</div>
</td></tr>
<tr><td class="e-pad" style="padding:36px 44px 34px;">
<h1 class="e-h1" style="margin:0 0 18px;font:800 28px/1.2 ${DISPLAY};letter-spacing:-.02em;color:${C.ink};">${esc(c.heading)}</h1>
${c.blocks.map(blockHtml).join("\n")}
${sign}
</td></tr>
</table>
</td></tr>
<tr><td align="center" class="e-foot" style="padding:26px 24px 0;">
<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 12px;"><tr>
<td valign="middle" style="padding-right:7px;"><img src="${faceSrc(LOGO_FACE, opts)}" width="24" height="24" alt="" style="display:block;border:0;"></td>
<td valign="middle" class="e-ink" style="font:800 18px/1 ${DISPLAY};letter-spacing:-.02em;color:${C.ink};">AliOS</td>
</tr></table>
<p class="e-muted" style="margin:0;font:400 12px/1.6 ${SANS};color:${C.muted};">${lines(c.footer)}${unsub}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

// ——— Plain text ———

function blockText(b: Block): string {
  switch (b.kind) {
    case "text":
    case "small":
      return b.text;
    case "callout":
      return b.text
        .split("\n")
        .map((l) => `> ${l}`)
        .join("\n");
    case "button":
      return `${b.label}:\n${b.url}`;
    case "rows":
      return [b.title?.toUpperCase(), ...b.rows.map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join("\n");
    case "steps":
      return b.steps.map((s, i) => `${i + 1}. ${s.title}: ${s.body}\n   ${s.url}`).join("\n\n");
    case "pass":
      return [`${b.title.toUpperCase()} (${b.holder})`, ...b.items.map((it) => `- ${it.label}: ${it.value}${it.note ? `\n  ${it.note}` : ""}`)].join("\n");
  }
}

function toText(c: EmailContent) {
  const parts = [c.heading, ...c.blocks.map(blockText)];
  if (c.signoff) parts.push(`${c.signoff.line}\n${c.signoff.name}`);
  parts.push(`--\n${c.footer}${c.unsubscribe ? `\n${c.unsubscribe.label}: ${c.unsubscribe.url}` : ""}`);
  return parts.join("\n\n");
}

/** One email, as HTML and plain text, with List-Unsubscribe headers when it can be stopped. */
export function renderEmail(c: EmailContent, opts: Options = {}): RenderedEmail {
  const out: RenderedEmail = { subject: c.subject, html: toHtml(c, opts), text: toText(c) };
  if (c.unsubscribe) {
    out.headers = { "List-Unsubscribe": `<${opts.oneClickUrl ?? c.unsubscribe.url}>` };
    if (opts.oneClickUrl) out.headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  if (opts.images === "inline") {
    const face = `oli-${c.face}`;
    const names = new Set([face, ...(c.signoff ? [`${face}-color`] : []), LOGO_FACE]);
    out.attachments = [...names].map((f) => ({ filename: `${f}.png`, path: `public/email/${f}.png`, contentId: f }));
  }
  return out;
}
