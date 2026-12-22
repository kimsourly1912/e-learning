import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { EditorView } from "@tiptap/pm/view";
import { codeGrammar } from "#shared/documents";
import type { CodeGrammar } from "#shared/documents";

// Colours in code blocks while the author types (M24, decision 0064). Decorations only: the document never changes, so
// a colour can't reach a save or count as an unsaved change. A block is highlighted a moment after it stops changing,
// and only that block; meanwhile its old colours move along with the text. The page's `.shiki-code` class picks the
// light or dark colour (main.css), as on the lesson page. No grammar, or one that can't load: plain text.

export interface CodeToken {
  /** Offsets in the block's text. */
  from: number;
  to: number;
  style: string;
}

export interface HighlightOptions {
  code: string;
  grammar: CodeGrammar;
}

export type HighlightCode = (options: HighlightOptions) => Promise<CodeToken[]>;

const COLOUR_DELAY_MS = 300;

/** Shiki, on demand. `import.meta.client` is false in the server build, so the bundler drops it there (as for Mermaid). */
async function highlightInBrowser(options: HighlightOptions) {
  if (!import.meta.client) throw new Error("Code colours run in the browser only");
  const { highlightCode } = await import("./code-highlighter");
  return highlightCode(options);
}

function codeBlocks(doc: ProseMirrorNode) {
  const found: { node: ProseMirrorNode; pos: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "codeBlock") found.push({ node, pos });
    return !node.isTextblock;
  });
  return found;
}

const key = new PluginKey<DecorationSet>("codeColors");

function codeColors(highlight: HighlightCode) {
  /** ProseMirror keeps a node object until its content or settings change, so a node here is a block already done. */
  const done = new WeakMap<ProseMirrorNode, CodeToken[]>();

  async function tokensOf(node: ProseMirrorNode) {
    const grammar = codeGrammar(node.attrs.language);
    if (!grammar || node.textContent === "") return [];
    try {
      return await highlight({ code: node.textContent, grammar });
    } catch {
      return [];
    }
  }

  function decorationsFor(view: EditorView) {
    const { doc } = view.state;
    const shown = key.getState(view.state) ?? DecorationSet.empty;
    const decorations = codeBlocks(doc).flatMap(({ node, pos }) => {
      const start = pos + 1;
      const tokens = done.get(node);
      // Changed again meanwhile: it keeps its old colours until its own turn.
      if (!tokens) return shown.find(start, start + node.content.size);
      return tokens.map((token) => Decoration.inline(start + token.from, start + token.to, { style: token.style }));
    });
    return DecorationSet.create(doc, decorations);
  }

  return new Plugin<DecorationSet>({
    key,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, shown) => (tr.getMeta(key) as DecorationSet | undefined) ?? shown.map(tr.mapping, tr.doc),
    },
    props: { decorations: (state) => key.getState(state) },
    view(view) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let closed = false;

      function schedule(delay: number) {
        clearTimeout(timer);
        timer = setTimeout(() => void colour(), delay);
      }

      async function colour() {
        for (const { node } of codeBlocks(view.state.doc)) {
          if (!done.has(node)) done.set(node, await tokensOf(node));
          if (closed) return;
        }
        // A new drawing would break off a word being composed (an accent, Khmer, Chinese): wait for it.
        if (view.composing) schedule(COLOUR_DELAY_MS);
        else view.dispatch(view.state.tr.setMeta(key, decorationsFor(view)));
      }

      schedule(0);
      return {
        update(_view, before) {
          if (view.state.doc !== before.doc) schedule(COLOUR_DELAY_MS);
        },
        destroy() {
          closed = true;
          clearTimeout(timer);
        },
      };
    },
  });
}

export const CodeColorsExtension = Extension.create<{ highlight: HighlightCode }>({
  name: "codeColors",
  addOptions() {
    return { highlight: highlightInBrowser };
  },
  addProseMirrorPlugins() {
    return [codeColors(this.options.highlight)];
  },
});
