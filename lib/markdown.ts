// Markdown <-> the editor's document JSON (Tiptap starter-kit nodes).
// Covers what documents use: headings, paragraphs, bullet and numbered lists,
// quotes, rules, bold, italic, inline code and links.

import type { RichDoc } from "./db/schema";
import type { RichNode } from "./rich-text";

type Mark = { type: string; attrs?: Record<string, unknown> };

// ---------- document -> markdown ----------

function inlineToMd(nodes: RichNode[] = []): string {
  return nodes
    .map((n) => {
      if (n.type === "hardBreak") return "  \n";
      if (n.type !== "text") return inlineToMd(n.content);
      let text = n.text ?? "";
      for (const m of (n.marks ?? []) as Mark[]) {
        if (m.type === "bold") text = `**${text}**`;
        else if (m.type === "italic") text = `*${text}*`;
        else if (m.type === "code") text = `\`${text}\``;
        else if (m.type === "strike") text = `~~${text}~~`;
        else if (m.type === "link") text = `[${text}](${String(m.attrs?.href ?? "")})`;
      }
      return text;
    })
    .join("");
}

function blockToMd(node: RichNode, indent = ""): string {
  switch (node.type) {
    case "heading":
      return `${"#".repeat(Number(node.attrs?.level) || 2)} ${inlineToMd(node.content)}`;
    case "paragraph":
      return indent + inlineToMd(node.content);
    case "bulletList":
    case "orderedList":
      return (node.content ?? [])
        .map((item, i) => {
          const marker = node.type === "orderedList" ? `${i + 1}.` : "-";
          const [first, ...rest] = item.content ?? [];
          const head = `${indent}${marker} ${first ? inlineToMd(first.content) : ""}`;
          const tail = rest.map((child) => blockToMd(child, `${indent}  `));
          return [head, ...tail].join("\n");
        })
        .join("\n");
    case "blockquote":
      return (node.content ?? []).map((c) => `> ${blockToMd(c)}`).join("\n");
    case "horizontalRule":
      return "---";
    case "codeBlock":
      return `\`\`\`\n${inlineToMd(node.content)}\n\`\`\``;
    default:
      return inlineToMd(node.content);
  }
}

export function docToMarkdown(doc: RichDoc): string {
  return ((doc.content ?? []) as RichNode[]).map((n) => blockToMd(n)).join("\n\n");
}

// ---------- markdown -> document ----------

const INLINE = /(\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_|`([^`]+)`|~~([^~]+)~~|\[([^\]]+)\]\((https?:\/\/[^)\s]+|mailto:[^)\s]+)\))/g;

function parseInline(text: string): RichNode[] {
  const out: RichNode[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index! > last) out.push({ type: "text", text: text.slice(last, m.index) });
    const [, , bold, bold2, ital, ital2, code, strike, linkText, href] = m;
    if (bold ?? bold2) out.push({ type: "text", text: bold ?? bold2, marks: [{ type: "bold" }] });
    else if (ital ?? ital2) out.push({ type: "text", text: ital ?? ital2, marks: [{ type: "italic" }] });
    else if (code) out.push({ type: "text", text: code, marks: [{ type: "code" }] });
    else if (strike) out.push({ type: "text", text: strike, marks: [{ type: "strike" }] });
    else if (linkText) out.push({ type: "text", text: linkText, marks: [{ type: "link", attrs: { href } }] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out.filter((n) => n.text);
}

const para = (text: string): RichNode => ({ type: "paragraph", content: parseInline(text) });

export function markdownToDoc(markdown: string): RichDoc {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: RichNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i++;
      continue;
    }
    const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      blocks.push({ type: "heading", attrs: { level: heading[1].length }, content: parseInline(heading[2]) });
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "horizontalRule" });
      i++;
      continue;
    }
    if (trimmed.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) quote.push(lines[i++].trim().replace(/^>\s?/, ""));
      blocks.push({ type: "blockquote", content: [para(quote.join(" "))] });
      continue;
    }
    const listMatch = trimmed.match(/^([-*+]|\d+[.)])\s+/);
    if (listMatch) {
      const ordered = /\d/.test(listMatch[1]);
      const items: RichNode[] = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(/^([-*+]|\d+[.)])\s+(.*)$/);
        if (!m || /\d/.test(m[1]) !== ordered) break;
        items.push({ type: "listItem", content: [para(m[2])] });
        i++;
      }
      blocks.push({ type: ordered ? "orderedList" : "bulletList", content: items });
      continue;
    }
    // A paragraph runs until a blank line or another block starts.
    const text: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s|>|[-*+]\s|\d+[.)]\s|-{3,}$)/.test(lines[i].trim())
    ) {
      text.push(lines[i].trim());
      i++;
    }
    blocks.push(para(text.join(" ")));
  }
  return { type: "doc", content: blocks };
}
