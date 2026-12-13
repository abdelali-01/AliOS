"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { useUnsavedChanges } from "@/lib/hooks/use-unsaved-changes";
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import {
  Bold,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Table,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import type { RichDoc } from "@/lib/db/schema";
import { TrailingParagraph, smartBlocks, type Signing } from "@/lib/tiptap-blocks";
import { VariableChips } from "@/lib/tiptap-variables";
import { VARIABLE_KEYS } from "@/lib/variables";
import { EditorPanel, type Insert, type PreviewOptions } from "./editor-panel";

type Props = {
  name: string;
  /** The form the content belongs to, when the editor sits outside it. */
  formId?: string;
  initial: RichDoc;
  /** Document language, for spellcheck and the signature wording. */
  lang?: string;
  /** Templates show {{variables}} as chips and offer the variables list. */
  mode: "template" | "document";
  preview: PreviewOptions;
  /** The left column: title, settings, status. Scrolls on its own on wide screens. */
  aside?: ReactNode;
  /** Buttons at the end of the toolbar, e.g. Save. */
  actions?: ReactNode;
  /** Documents only: your saved signature and the names a new Signatures block starts with. */
  signing?: Signing;
};

/**
 * The document workspace, in three columns on wide screens: settings, the
 * white A4 sheet, and the Insert / PDF preview panel. It fills the screen and
 * each column scrolls on its own, so the page never does. Smaller screens
 * stack the columns and scroll as a normal page. The JSON lives in a hidden
 * input named `name` for the surrounding form.
 */
export function RichEditor({ name, formId, initial, lang = "fr", mode, preview, aside, actions, signing }: Props) {
  const [json, setJson] = useState(() => JSON.stringify(initial));
  // After a save the page re-renders with the saved content as `initial`.
  const savedJson = useMemo(() => stableStringify(initial), [initial]);
  const [current, setCurrent] = useState<string | null>(null);
  useUnsavedChanges(current !== null && current !== savedJson);
  // Small screens show one pane at a time.
  const [pane, setPane] = useState<"write" | "panel">("write");
  // Until you click or type in the text, inserts go to the end, not the top.
  const touched = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
      TableKit.configure({ table: { resizable: false } }),
      ...smartBlocks({ ownerSignature: signing?.ownerSignature ?? null, signable: mode === "document" }),
      ...(mode === "template" ? [VariableChips.configure({ known: VARIABLE_KEYS })] : []),
      // Invoice templates are mostly blocks: keep a line to write on after the last one.
      ...(preview.invoice ? [TrailingParagraph] : []),
    ],
    content: initial as JSONContent,
    immediatelyRender: false,
    editorProps: {
      attributes: { class: "doc", lang, spellcheck: "true", "aria-label": "Document text" },
      handleDOMEvents: {
        mousedown: () => {
          touched.current = true;
          return false;
        },
        keydown: () => {
          touched.current = true;
          return false;
        },
      },
    },
    onUpdate: ({ editor }) => {
      const value = editor.getJSON();
      setJson(JSON.stringify(value));
      setCurrent(stableStringify(value));
    },
  });

  /** Inserts at the cursor without scrolling; reveals the spot only if it is off screen. */
  const insert: Insert = (build) => {
    if (!editor) return;
    build(editor.chain().focus(touched.current ? null : "end", { scrollIntoView: false })).run();
    touched.current = true;
    setPane("write");
    // After the pane switch on small screens has rendered.
    requestAnimationFrame(() => requestAnimationFrame(() => reveal(editor, scroller.current)));
  };

  return (
    <div className="flex flex-col gap-4 xl:grid xl:h-full xl:grid-cols-[17rem_minmax(0,1fr)_23rem] xl:gap-5">
      <input type="hidden" name={name} value={json} form={formId} />

      {aside && <div className="xl:min-h-0 xl:overflow-y-auto xl:overscroll-contain xl:px-1.5 xl:py-1">{aside}</div>}

      <div role="tablist" aria-label="Editor view" className="tabs xl:hidden">
        <button type="button" role="tab" aria-selected={pane === "write"} onClick={() => setPane("write")} className="tab">Write</button>
        <button type="button" role="tab" aria-selected={pane === "panel"} onClick={() => setPane("panel")} className="tab">
          Insert & preview
        </button>
      </div>

      <section aria-label="Document" className={`min-w-0 xl:flex xl:min-h-0 xl:flex-col ${pane === "write" ? "" : "max-xl:hidden"}`}>
        {editor ? <Toolbar editor={editor} actions={actions} /> : <div className="h-12 shrink-0 rounded-t-xl border border-b-0 border-line bg-surface" />}
        {/* A white A4 sheet in every theme, with the PDF's text width. */}
        <div ref={scroller} className="rounded-b-xl border border-t-0 border-line bg-sunken px-2 py-4 sm:px-6 sm:py-8 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:overscroll-contain">
          <div className="paper mx-auto w-full max-w-[210mm] rounded-sm px-5 py-8 shadow-[0_1px_3px_rgb(15_14_26/0.12)] ring-1 ring-line sm:px-[16mm] sm:py-[18mm]">
            <EditorContent editor={editor} />
            {!editor && <div aria-hidden className="h-96 animate-pulse rounded-lg bg-tint" />}
          </div>
        </div>
      </section>

      <div className={`xl:min-h-0 ${pane === "panel" ? "" : "max-xl:hidden"}`}>
        <EditorPanel
          insert={insert}
          ready={Boolean(editor)}
          json={json}
          lang={lang}
          mode={mode}
          preview={preview}
          signing={signing}
        />
      </div>
    </div>
  );
}

/**
 * Scrolls the cursor into view only when it is out of sight: inside the
 * document column on wide screens, or the page on smaller ones.
 */
function reveal(editor: Editor, scroller: HTMLElement | null) {
  const { top, bottom } = editor.view.coordsAtPos(editor.state.selection.from);
  const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  if (scroller && scroller.scrollHeight > scroller.clientHeight && getComputedStyle(scroller).overflowY === "auto") {
    const box = scroller.getBoundingClientRect();
    if (top >= box.top + 16 && bottom <= box.bottom - 16) return;
    scroller.scrollBy({ top: top - (box.top + box.height / 2), behavior });
    return;
  }
  // The top bar's real height: it grows by the notch when installed on iOS.
  const topbar = document.querySelector("header")?.getBoundingClientRect().height || 56;
  // The formatting toolbar is sticky under the top bar on smaller screens.
  if (top >= topbar + 96 && bottom <= window.innerHeight - 24) return;
  window.scrollBy({ top: top - window.innerHeight / 2, behavior });
}

/** JSON with sorted keys: Postgres jsonb doesn't keep key order. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function Toolbar({ editor, actions }: { editor: Editor; actions?: ReactNode }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h1: e.isActive("heading", { level: 1 }),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      table: e.isActive("table"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });

  const chain = () => editor.chain().focus();
  const button = (label: string, Icon: LucideIcon, active: boolean, run: () => void, disabled = false) => (
    <button
      key={label}
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      className={`flex size-9 cursor-pointer items-center justify-center rounded-lg disabled:cursor-default disabled:opacity-30 ${active ? "bg-tint text-primary" : "text-muted hover:bg-tint hover:text-ink"}`}
    >
      <Icon size={16} aria-hidden />
    </button>
  );
  const text = (label: string, run: () => void, danger = false) => (
    <button
      key={label}
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      className={`min-h-8 cursor-pointer rounded-lg px-2.5 text-[12.5px] font-medium ${danger ? "text-late hover:bg-late-soft" : "text-muted hover:bg-tint hover:text-ink"}`}
    >
      {label}
    </button>
  );
  const divider = (k: string) => <span key={k} aria-hidden className="mx-1 h-5 w-px bg-line" />;

  return (
    <div className="z-10 shrink-0 rounded-t-xl border border-line bg-surface/95 backdrop-blur max-xl:sticky max-xl:top-(--topbar-h)">
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 px-2 py-1.5">
        {button("Title", Heading1, state.h1, () => chain().toggleHeading({ level: 1 }).run())}
        {button("Section heading", Heading2, state.h2, () => chain().toggleHeading({ level: 2 }).run())}
        {button("Subheading", Heading3, state.h3, () => chain().toggleHeading({ level: 3 }).run())}
        {divider("d1")}
        {button("Bold", Bold, state.bold, () => chain().toggleBold().run())}
        {button("Italic", Italic, state.italic, () => chain().toggleItalic().run())}
        {button("Underline", Underline, state.underline, () => chain().toggleUnderline().run())}
        {button("Strikethrough", Strikethrough, state.strike, () => chain().toggleStrike().run())}
        {divider("d2")}
        {button("Bulleted list", List, state.bullet, () => chain().toggleBulletList().run())}
        {button("Numbered list", ListOrdered, state.ordered, () => chain().toggleOrderedList().run())}
        {button("Quote", Quote, state.quote, () => chain().toggleBlockquote().run())}
        {button("Divider", Minus, false, () => chain().setHorizontalRule().run())}
        {button("Insert table", Table, state.table, () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}
        {divider("d3")}
        {button("Undo", Undo2, false, () => chain().undo().run(), !state.canUndo)}
        {button("Redo", Redo2, false, () => chain().redo().run(), !state.canRedo)}
        {actions && <div className="ml-auto flex items-center gap-2 pl-2">{actions}</div>}
      </div>
      {state.table && (
        <div role="toolbar" aria-label="Table" className="flex flex-wrap items-center gap-0.5 border-t border-line px-2 py-1">
          <span className="mr-1 text-[12px] font-medium text-faint">Table</span>
          {text("+ Row", () => chain().addRowAfter().run())}
          {text("− Row", () => chain().deleteRow().run())}
          {text("+ Column", () => chain().addColumnAfter().run())}
          {text("− Column", () => chain().deleteColumn().run())}
          {text("Header row", () => chain().toggleHeaderRow().run())}
          {text("Delete table", () => chain().deleteTable().run(), true)}
        </div>
      )}
    </div>
  );
}
