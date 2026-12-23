import { Extension, wrappingInputRule } from "@tiptap/core";
import type { AnyExtension, Editor } from "@tiptap/core";
import { Dropcursor, Gapcursor, TrailingNode } from "@tiptap/extensions";
import { ListKeymap } from "@tiptap/extension-list";
import { Plugin } from "@tiptap/pm/state";
import { parseDocumentMarkdown } from "#shared/documents/markdown";
import { BlockMovesExtension } from "./block-moves";
import { BlockProblemsExtension } from "./block-problems";
import { CodeColorsExtension } from "./code-colors";
import { comarkToTiptap } from "./comark-to-tiptap";
import { PasteVideoExtension } from "./paste-video";
import { TabbedBlocksExtension } from "./tabbed-blocks";
import { TurnIntoExtension } from "./turn-into";

// How the editor behaves while the author types (M17), apart from its schema: Markdown shortcuts, pasted Markdown and
// scrolling after a cursor key.
// Plain TipTap and ProseMirror, no Vue. Typing `## `, `- `, `1. `, `> `, `---` and a fence of three backticks comes from
// the node extensions' own input rules; here is only what they don't have: `::tip ` and the other callouts.

const CALLOUTS = ["note", "tip", "warning", "caution"] as const;

/** `::tip ` at the start of a line turns it into a tip, as the stored Markdown starts one. */
const CalloutShortcuts = Extension.create({
  name: "calloutShortcuts",
  addInputRules() {
    return CALLOUTS.flatMap((name) => {
      const type = this.editor.schema.nodes[name];
      return type ? [wrappingInputRule({ find: new RegExp(`^::${name}\\s$`), type })] : [];
    });
  },
});

const CURSOR_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

/**
 * Keeps a cursor moved from the keyboard clear of the floating toolbar (the view's `scrollMargin`). The browser moves it
 * and knows nothing of the toolbar, and ProseMirror reads the new place only later (`selectionchange`): so the scroll is
 * asked for when that selection arrives, never on the key itself, which still sees the old place.
 */
const KeyboardScroll = Extension.create({
  name: "keyboardScroll",
  addProseMirrorPlugins() {
    let byKey = false;
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            keydown: (_view, event) => {
              byKey = CURSOR_KEYS.has(event.key);
              return false;
            },
            mousedown: () => {
              byKey = false;
              return false;
            },
          },
        },
        appendTransaction: (transactions, _oldState, newState) =>
          byKey && transactions.some((tr) => tr.selectionSet && !tr.docChanged) ? newState.tr.scrollIntoView() : null,
      }),
    ];
  },
});

/** A line that starts a block or has inline marks: only then is pasted text read as Markdown (else it pastes as text). */
const BLOCK_MARKDOWN = /^(?:#{1,6} |[-*+] |\d+[.)] |> |```|~~~|::[a-z]|\|.+\|\s*$|-{3,}\s*$)/m;
const INLINE_MARKDOWN = /\*\*[^*\n]+\*\*|(?<![\w`])`[^`\n]+`(?!\w)|\[[^\]\n]+\]\([^)\n]+\)|~~[^~\n]+~~/;

export function looksLikeMarkdown(text: string) {
  return BLOCK_MARKDOWN.test(text) || INLINE_MARKDOWN.test(text);
}

/** Markdown pasted text -> the editor's blocks, or why it can't be used. Nothing is dropped: the caller pastes as text. */
export async function markdownPaste(options: { editor: Pick<Editor, "schema">; text: string }) {
  const { editor, text } = options;
  const tree = await parseDocumentMarkdown(text);
  const converted = comarkToTiptap({ nodes: tree.nodes });
  if (converted.problems.length > 0) return { ok: false as const, problems: converted.problems };
  try {
    editor.schema.nodeFromJSON(converted.content).check();
  } catch (error) {
    return { ok: false as const, problems: [error instanceof Error ? error.message : String(error)] };
  }
  return { ok: true as const, content: converted.content.content ?? [] };
}

export interface PasteMarkdownOptions {
  /** Told when pasted Markdown has something the lesson can't hold, so it was pasted as plain text instead. */
  onProblems: (messages: string[]) => void;
}

function pasteMarkdown(options: PasteMarkdownOptions) {
  const { onProblems } = options;
  return Extension.create({
    name: "pasteMarkdown",
    addProseMirrorPlugins() {
      const editor = this.editor;
      let asText = false;
      return [
        new Plugin({
          props: {
            handlePaste(view, event) {
              const text = event.clipboardData?.getData("text/plain") ?? "";
              if (asText || !looksLikeMarkdown(text) || editor.isActive("codeBlock")) return false;
              void markdownPaste({ editor, text }).then((result) => {
                if (result.ok) {
                  editor.chain().focus().insertContent(result.content).run();
                  return;
                }
                asText = true;
                view.pasteText(text);
                asText = false;
                onProblems([`Some of the pasted Markdown can't be used in a lesson, so it was pasted as plain text: ${result.problems.join("; ")}`]);
              });
              return true;
            },
          },
        }),
      ];
    },
  });
}

/** Everything the editor does besides holding the schema's nodes and marks. */
export function editorBehaviour(options: PasteMarkdownOptions): AnyExtension[] {
  return [
    Dropcursor.configure({ color: "var(--ui-primary)", width: 2 }),
    Gapcursor,
    TrailingNode,
    ListKeymap,
    KeyboardScroll,
    CalloutShortcuts,
    PasteVideoExtension,
    pasteMarkdown(options),
    BlockMovesExtension,
    TurnIntoExtension,
    TabbedBlocksExtension,
    BlockProblemsExtension,
    CodeColorsExtension,
  ];
}
