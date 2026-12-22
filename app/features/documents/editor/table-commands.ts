import type { CommandProps } from "@tiptap/core";
import { Table } from "@tiptap/extension-table";
import { TableMap, isInTable, selectedRect } from "@tiptap/pm/tables";
import { Plugin } from "@tiptap/pm/state";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import type { ALIGN_STYLES } from "#shared/documents/blocks";

// Tables within what Markdown can hold (M24, decision 0064). TipTap's own row and column commands keep their names, so
// every way in follows the same rules (the grips' menus, and Tab in the last cell):
// - The first row is the header, always: a GFM table has exactly one. It can't be deleted or turned off, and no row
//   goes above it.
// - Deleting the last body row or the last column deletes the table.
// - A column has one alignment, so a new row's cells take it. ProseMirror makes them with none, and a save would then be
//   refused: the Markdown reads back aligned.
// Cells pasted from another table bring their own alignment, so every change is followed by the same tidying.
// All commands act on the cell with the cursor, or on every row or column the cell selection touches. A grip selects its
// cell first: `chain().setCellSelection({ anchorCell, headCell })`.

type AlignOf<Style> = Style extends `text-align:${infer Align}` ? Align : never;
/** A column's alignment, from the catalog's `style` values. Null: none set. */
export type ColumnAlign = AlignOf<(typeof ALIGN_STYLES)[number]> | null;

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    documentTable: {
      /** Aligns every cell of the selected columns; null takes the alignment off. */
      setColumnAlign: (align: ColumnAlign) => ReturnType;
    };
  }
}

/** The rows and columns the selection touches, or null outside a table. */
function rectOf(state: EditorState) {
  return isInTable(state) ? selectedRect(state) : null;
}

/** After a row or column went in: the first row's cells are header cells, the others aren't, and each column has its header's alignment. */
function tidyTable(options: { tr: Transaction; tableStart: number }) {
  const { tr, tableStart } = options;
  const table = tr.doc.nodeAt(tableStart - 1);
  if (!table) return;
  const { tableHeader, tableCell } = tr.doc.type.schema.nodes;
  const map = TableMap.get(table);
  for (let row = 0; row < map.height; row += 1) {
    for (let column = 0; column < map.width; column += 1) {
      const pos = map.map[row * map.width + column]!;
      const cell = table.nodeAt(pos)!;
      const type = row === 0 ? tableHeader : tableCell;
      const align = table.nodeAt(map.map[column]!)!.attrs.align;
      // Same size, so the other cells stay where the map says.
      if (cell.type !== type || cell.attrs.align !== align) tr.setNodeMarkup(tableStart + pos, type, { ...cell.attrs, align });
    }
  }
}

function setColumnAlign(options: { props: CommandProps; align: ColumnAlign }) {
  const { props, align } = options;
  const { state, tr, dispatch } = props;
  const rect = rectOf(state);
  if (!rect) return false;
  if (dispatch) {
    const cells = rect.map.cellsInRect({ left: rect.left, right: rect.right, top: 0, bottom: rect.map.height });
    for (const pos of cells) tr.setNodeAttribute(rect.tableStart + pos, "align", align);
  }
  return true;
}

/** Tidies every table after a change that no command of ours made: pasted or dropped cells keep their old alignment. */
function tidyTables() {
  return new Plugin({
    appendTransaction(transactions, _before, state) {
      if (!transactions.some((each) => each.docChanged)) return null;
      const { tr } = state;
      state.doc.descendants((node, pos) => {
        if (node.type.name !== "table") return !node.isTextblock;
        tidyTable({ tr, tableStart: pos + 1 });
        return false;
      });
      return tr.docChanged ? tr : null;
    },
  });
}

export const DocumentTable = Table.extend({
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), tidyTables()];
  },
  addCommands() {
    const base = this.parent!();

    function insert(name: "addRowBefore" | "addRowAfter" | "addColumnBefore" | "addColumnAfter") {
      return () => (props: CommandProps) => {
        const rect = rectOf(props.state);
        if (!rect || (name === "addRowBefore" && rect.top === 0)) return false;
        if (!base[name]!()(props)) return false;
        if (props.dispatch) tidyTable({ tr: props.tr, tableStart: rect.tableStart });
        return true;
      };
    }

    return {
      ...base,
      addRowBefore: insert("addRowBefore"),
      addRowAfter: insert("addRowAfter"),
      addColumnBefore: insert("addColumnBefore"),
      addColumnAfter: insert("addColumnAfter"),
      deleteRow: () => (props) => {
        const rect = rectOf(props.state);
        if (!rect || rect.top === 0) return false;
        const everyBodyRow = rect.top === 1 && rect.bottom === rect.map.height;
        return (everyBodyRow ? base.deleteTable! : base.deleteRow!)()(props);
      },
      deleteColumn: () => (props) => {
        const rect = rectOf(props.state);
        if (!rect) return false;
        const everyColumn = rect.left === 0 && rect.right === rect.map.width;
        return (everyColumn ? base.deleteTable! : base.deleteColumn!)()(props);
      },
      toggleHeaderRow: () => () => false,
      toggleHeaderColumn: () => () => false,
      toggleHeaderCell: () => () => false,
      setColumnAlign: (align) => (props) => setColumnAlign({ props, align }),
    };
  },
});
