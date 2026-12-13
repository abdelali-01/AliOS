import { Extension } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";

// Shows every {{key}} in the editor as a chip. The text itself stays plain,
// so templates remain ordinary rich text; unknown keys get a warning tone.

const TOKEN = /\{\{\s*([a-zA-Z.]+)\s*\}\}/g;

function decorate(doc: PMNode, known: Set<string>) {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    for (const m of node.text.matchAll(TOKEN)) {
      const ok = known.has(m[1]);
      decorations.push(
        Decoration.inline(pos + m.index, pos + m.index + m[0].length, {
          class: ok ? "var-chip" : "var-chip var-chip-unknown",
          title: ok ? `Filled from the lead: ${m[1]}` : `Unknown variable: ${m[1]}`,
        }),
      );
    }
  });
  return DecorationSet.create(doc, decorations);
}

export const VariableChips = Extension.create<{ known: Set<string> }>({
  name: "variableChips",
  addOptions() {
    return { known: new Set<string>() };
  },
  addProseMirrorPlugins() {
    const known = this.options.known;
    return [
      new Plugin({
        key: new PluginKey("variableChips"),
        state: {
          init: (_, { doc }) => decorate(doc, known),
          apply: (tr, old) => (tr.docChanged ? decorate(tr.doc, known) : old),
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});
