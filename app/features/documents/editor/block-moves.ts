import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Selection, Transaction } from "@tiptap/pm/state";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";

// Moving a block up or down (M17): from the drag handle's menu, and from the keyboard with Alt+Shift+Up and
// Alt+Shift+Down on the top-level block that holds the cursor, so the menu's moves don't need a mouse. A block only
// moves among its own siblings (a list item stays in its list, a tab in its tabs), and the cursor goes with it.

export type MoveDirection = "up" | "down";

interface BlockAt {
  doc: ProseMirrorNode;
  /** Where the block starts (a node's position, as the drag handle gives it). */
  pos: number;
  direction: MoveDirection;
}

/** The block at `pos` and the sibling it would swap with, or null at the start or end of its parent. */
function swapPair(options: BlockAt) {
  const { doc, pos, direction } = options;
  const node = doc.nodeAt(pos);
  if (!node) return null;
  const $pos = doc.resolve(pos);
  const siblingIndex = direction === "up" ? $pos.index() - 1 : $pos.index() + 1;
  if (siblingIndex < 0 || siblingIndex >= $pos.parent.childCount) return null;
  return { node, sibling: $pos.parent.child(siblingIndex) };
}

/** Where the block at `pos` would start after the move, or null when it can't move that way. */
export function moveTarget(options: BlockAt) {
  const { pos, direction } = options;
  const pair = swapPair(options);
  if (!pair) return null;
  // Up: the block goes where its sibling started. Down: after the sibling, which moves back by the block's size.
  return direction === "up" ? pos - pair.sibling.nodeSize : pos + pair.sibling.nodeSize;
}

export interface MoveBlockOptions {
  /** The command's transaction: the move is added to it. */
  tr: Transaction;
  pos: number;
  direction: MoveDirection;
}

/** Swaps the block at `pos` with its sibling in `tr`; false (and `tr` untouched) at the start or end of its parent. */
export function moveBlock(options: MoveBlockOptions) {
  const { tr, pos, direction } = options;
  const node = tr.doc.nodeAt(pos);
  const target = moveTarget({ doc: tr.doc, pos, direction });
  if (!node || target === null) return false;
  const end = pos + node.nodeSize;
  const { selection } = tr;
  tr.delete(pos, end).insert(target, node);
  if (selection instanceof NodeSelection && selection.from === pos) {
    tr.setSelection(NodeSelection.create(tr.doc, target));
  } else if (selection.from >= pos && selection.to <= end) {
    tr.setSelection(TextSelection.create(tr.doc, target + (selection.from - pos), target + (selection.to - pos)));
  }
  tr.scrollIntoView();
  return true;
}

/** Where the top-level block that holds the selection starts. */
export function topLevelBlockAt(options: { selection: Selection }) {
  const { selection } = options;
  const { $from } = selection;
  return $from.depth === 0 ? selection.from : $from.before(1);
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    blockMoves: {
      /** Moves the block at `pos` (by default the top-level block with the cursor) up or down among its siblings. */
      moveBlock: (options: { direction: MoveDirection; pos?: number }) => ReturnType;
    };
  }
}

export const BlockMovesExtension = Extension.create({
  name: "blockMoves",
  addCommands() {
    return {
      moveBlock:
        (options) =>
        ({ tr, dispatch }) => {
          const { direction } = options;
          const pos = options.pos ?? topLevelBlockAt({ selection: tr.selection });
          if (!dispatch) return swapPair({ doc: tr.doc, pos, direction }) !== null;
          return moveBlock({ tr, pos, direction });
        },
    };
  },
  addKeyboardShortcuts() {
    return {
      "Alt-Shift-ArrowUp": () => this.editor.commands.moveBlock({ direction: "up" }),
      "Alt-Shift-ArrowDown": () => this.editor.commands.moveBlock({ direction: "down" }),
    };
  },
});
