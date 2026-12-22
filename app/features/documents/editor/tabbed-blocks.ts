import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

// Tabs and code groups show one child at a time, as on the lesson page (M25). Which one is only how the editor looks:
// it is plugin state, never in the document, so never in a save. The child holding the cursor is always the one shown;
// otherwise the last one chosen, else the first. The others are hidden by a node decoration.

/** Each tabbed block's node name, and its children's. */
const TABBED: ReadonlyMap<string, string> = new Map([["tabs", "tabsItem"], ["codeGroup", "codeBlock"]]);

/** The chosen children, by position. */
const key = new PluginKey<readonly number[]>("tabbedBlocks");

function isTabChild(options: { doc: ProseMirrorNode; pos: number }) {
  const { doc, pos } = options;
  if (pos < 0 || pos >= doc.content.size) return false;
  const node = doc.nodeAt(pos);
  return node !== null && TABBED.get(doc.resolve(pos).parent.type.name) === node.type.name;
}

/** Where a chosen child is after a change: an edit of its own attributes moves its start one way, text before it the other. */
function follow(options: { tr: Transaction; pos: number }) {
  const { tr, pos } = options;
  return [1, -1].map((side) => tr.mapping.map(pos, side)).find((at) => isTabChild({ doc: tr.doc, pos: at }));
}

/** Replaces its block's choice. */
function choose(options: { doc: ProseMirrorNode; chosen: readonly number[]; pos: number }) {
  const { doc, chosen, pos } = options;
  const block = doc.resolve(pos).start();
  return [...chosen.filter((other) => doc.resolve(other).start() !== block), pos];
}

/** The tab children around a position, outermost first. */
function around(options: { doc: ProseMirrorNode; at: number }) {
  const { doc, at } = options;
  const $at = doc.resolve(at);
  return Array.from({ length: $at.depth }, (_, depth) => $at.before(depth + 1)).filter((pos) => isTabChild({ doc, pos }));
}

/** The child the tabbed block at `pos` shows, by index. */
export function shownTab(options: { state: EditorState; pos: number }) {
  const { state, pos } = options;
  const block = state.doc.nodeAt(pos);
  const chosen = key.getState(state) ?? [];
  let shown = 0;
  block?.forEach((_, offset, index) => {
    if (chosen.includes(pos + 1 + offset)) shown = index;
  });
  return shown;
}

/** Where the n-th child of the block at `pos` starts. */
export function tabPos(options: { block: ProseMirrorNode; pos: number; index: number }) {
  const { block, pos, index } = options;
  let at = pos + 1;
  for (let before = 0; before < index; before += 1) at += block.child(before).nodeSize;
  return at;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    tabbedBlocks: {
      /** Shows the child that starts at `pos`. */
      showTab: (pos: number) => ReturnType;
    };
  }
}

export const TabbedBlocksExtension = Extension.create({
  name: "tabbedBlocks",
  addCommands() {
    return {
      showTab:
        (pos) =>
        ({ tr, dispatch }) => {
          if (!isTabChild({ doc: tr.doc, pos })) return false;
          if (dispatch) dispatch(tr.setMeta(key, pos));
          return true;
        },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin<readonly number[]>({
        key,
        state: {
          init: () => [],
          apply(tr, chosen) {
            const picked = tr.getMeta(key) as number | undefined;
            if (!tr.docChanged && !tr.selectionSet && picked === undefined) return chosen;
            let next = tr.docChanged ? chosen.flatMap((pos) => follow({ tr, pos }) ?? []) : chosen;
            // The cursor's tabs, then the one picked: a click on a tab counts even while the cursor is in another.
            const cursor = tr.selectionSet || tr.docChanged ? around({ doc: tr.doc, at: tr.selection.from }) : [];
            for (const pos of picked === undefined ? cursor : [picked]) next = choose({ doc: tr.doc, chosen: next, pos });
            return next;
          },
        },
        props: {
          decorations(state) {
            const hidden: Decoration[] = [];
            state.doc.descendants((node, pos) => {
              if (!TABBED.has(node.type.name)) return true;
              const shown = shownTab({ state, pos });
              node.forEach((child, offset, index) => {
                if (index !== shown) hidden.push(Decoration.node(pos + 1 + offset, pos + 1 + offset + child.nodeSize, { class: "hidden" }));
              });
              return true;
            });
            return DecorationSet.create(state.doc, hidden);
          },
        },
      }),
    ];
  },
});
