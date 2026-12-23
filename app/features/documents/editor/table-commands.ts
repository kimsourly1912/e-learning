import type { CommandProps } from "@tiptap/core";
import { Table } from "@tiptap/extension-table";
import { Fragment } from "@tiptap/pm/model";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { CellSelection, TableMap, isInTable, selectedRect } from "@tiptap/pm/tables";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { EditorView } from "@tiptap/pm/view";
import type { ALIGN_STYLES } from "#shared/documents/blocks";
import { tableChipClass } from "#shared/documents/table-classes";
import { COLUMN_WIDTH_MAX, COLUMN_WIDTH_MIN, TABLE_BORDERS, TABLE_LAYOUTS } from "#shared/documents/table-look";
import type { TableBorders, TableColor, TableLayout, TableOption } from "#shared/documents/table-look";
import { sortedRows } from "./table-sort";
import type { SortDirection } from "./table-sort";

// Tables within what Markdown can hold (M24, decision 0064). TipTap's own row and column commands keep their names, so
// every way in follows the same rules (the grips' menus, and Tab in the last cell):
// - The first row is the header, always: a GFM table has exactly one. It can't be deleted or turned off, and no row
//   goes above it.
// - Deleting the last body row or the last column deletes the table.
// - A column has one alignment, so a new row's cells take it. ProseMirror makes them with none, and a save would then be
//   refused: the Markdown reads back aligned.
// Cells pasted from another table bring their own alignment, so every change is followed by the same tidying.
// Since decision 0082 a table also has a look (shared/documents/table-look.ts): a width per column (all or none), a colour
// per cell, and dropdown options per column, on its header cell. Rows move and sort whole, under a header that stays.
// Enter in a cell starts a new line. A dropdown's cell takes one of its options, so typing there opens the list.
// All commands act on the cell with the cursor, or on every row or column the cell selection touches. A grip selects its
// cell first: `chain().setCellSelection({ anchorCell, headCell })`.

type AlignOf<Style> = Style extends `text-align:${infer Align}` ? Align : never;
/** Where a row or column goes: up or left, down or right. */
export type TableStep = "back" | "forward";

export interface TableLookChange {
  /** Where the table starts. The cursor needn't be in it. */
  pos: number;
  /** One per column, or null for none. */
  widths?: readonly number[] | null;
  layout?: TableLayout | null;
  borders?: TableBorders | null;
}

/** Sent on the editor's element when a dropdown's cell is typed in: the table's view opens the list. */
export const OPEN_OPTIONS_EVENT = "table-options";

/** A new column's width in a table that has widths. */
const NEW_COLUMN_WIDTH = 160;

/** A column's alignment, from the catalog's `style` values. Null: none set. */
export type ColumnAlign = AlignOf<(typeof ALIGN_STYLES)[number]> | null;

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    documentTable: {
      /** Aligns every cell of the selected columns; null takes the alignment off. */
      setColumnAlign: (align: ColumnAlign) => ReturnType;
      /** Moves the selected rows one place. The header stays where it is. */
      moveTableRow: (step: TableStep) => ReturnType;
      /** Moves the selected columns one place, with their width, colours and dropdown. */
      moveTableColumn: (step: TableStep) => ReturnType;
      /** Sorts the rows under the header by the selected column. */
      sortTable: (direction: SortDirection) => ReturnType;
      /** Colours the selected cells; null takes the colour off. */
      setCellFill: (color: TableColor | null) => ReturnType;
      /** Sets the widths, the layout or the borders of the table at `pos`. What is left out stays. */
      setTableLook: (change: TableLookChange) => ReturnType;
      /** Makes the selected column a dropdown, or plain text again (null). `renamed`: old labels and their new ones. */
      setColumnOptions: (change: { options: TableOption[] | null; renamed?: ReadonlyMap<string, string> }) => ReturnType;
      /** Puts an option (or nothing) in the selected cell of a dropdown column. */
      chooseOption: (label: string | null) => ReturnType;
    };
  }
}

/** The rows and columns the selection touches, or null outside a table. */
function rectOf(state: EditorState) {
  return isInTable(state) ? selectedRect(state) : null;
}

/**
 * After a row or column went in: the first row's cells are header cells, the others aren't, and each column has its
 * header's alignment and width. A table has a width for every column or for none, and only a header has options.
 */
function tidyTable(options: { tr: Transaction; tableStart: number }) {
  const { tr, tableStart } = options;
  const table = tr.doc.nodeAt(tableStart - 1);
  if (!table) return;
  const { tableHeader, tableCell } = tr.doc.type.schema.nodes;
  const map = TableMap.get(table);
  const headers = Array.from({ length: map.width }, (_, column) => table.nodeAt(map.map[column]!)!);
  const sized = table.attrs.layout !== "fit" && headers.some((header) => header.attrs.width !== null);
  const widths = headers.map((header) => (sized ? ((header.attrs.width as number | null) ?? NEW_COLUMN_WIDTH) : null));
  for (let row = 0; row < map.height; row += 1) {
    for (let column = 0; column < map.width; column += 1) {
      const pos = map.map[row * map.width + column]!;
      const cell = table.nodeAt(pos)!;
      const type = row === 0 ? tableHeader : tableCell;
      const align = headers[column]!.attrs.align;
      const width = widths[column];
      const options = row === 0 ? cell.attrs.options : null;
      const same = cell.type === type && cell.attrs.align === align && cell.attrs.width === width && cell.attrs.options === options;
      // Same size, so the other cells stay where the map says.
      if (!same) tr.setNodeMarkup(tableStart + pos, type, { ...cell.attrs, align, width, options });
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

interface ReorderOptions {
  props: CommandProps;
  /** The old row at each new place. */
  rows: readonly number[];
  /** The old column at each new place. */
  columns: readonly number[];
}

const places = (count: number) => Array.from({ length: count }, (_, index) => index);

/** Puts the table's rows and columns in a new order. The cursor, or the selected cells, go along. */
function reorder(options: ReorderOptions) {
  const { props, rows, columns } = options;
  const { state, tr, dispatch } = props;
  const rect = rectOf(state)!;
  // A merged cell (pasted; it can't be saved) sits in several places, so its table stays as it is.
  if (new Set(rect.map.map).size !== rect.map.map.length) return false;
  if (!dispatch) return true;
  const { table, tableStart } = rect;
  const { selection } = state;
  const moved = rows.map((row) => {
    const old = table.child(row);
    return old.copy(Fragment.from(columns.map((column) => old.child(column))));
  });
  tr.replaceWith(tableStart, tableStart + table.content.size, moved);
  const map = TableMap.get(tr.doc.nodeAt(tableStart - 1)!);
  const at = (cell: { row: number; column: number }) => tableStart + map.map[rows.indexOf(cell.row) * map.width + columns.indexOf(cell.column)]!;
  const first = { row: rect.top, column: rect.left };
  if (selection instanceof CellSelection) {
    // The corners of what was selected: a sort may have put its rows apart, so then only the first one stays selected.
    const last = { row: rect.bottom - 1, column: rect.right - 1 };
    const together = Math.abs(rows.indexOf(last.row) - rows.indexOf(first.row)) === last.row - first.row;
    tr.setSelection(CellSelection.create(tr.doc, at(first), at(together ? last : { ...first, column: last.column })));
  } else {
    const inside = selection.from - (tableStart + rect.map.map[first.row * rect.map.width + first.column]!);
    tr.setSelection(TextSelection.create(tr.doc, at(first) + inside));
  }
  tr.scrollIntoView();
  return true;
}

/** The order after the lines from `start` up to `end` move one place, or null when they can't. */
function shifted(options: { count: number; start: number; end: number; step: TableStep; first: number }) {
  const { count, start, end, step, first } = options;
  const target = step === "back" ? start - 1 : end;
  if (start < first || target < first || target >= count) return null;
  const order = places(count);
  const [neighbour] = order.splice(target, 1);
  order.splice(step === "back" ? end - 1 : start, 0, neighbour!);
  return order;
}

function moveRows(options: { props: CommandProps; step: TableStep }) {
  const { props, step } = options;
  const rect = rectOf(props.state);
  const rows = rect && shifted({ count: rect.map.height, start: rect.top, end: rect.bottom, step, first: 1 });
  return rows ? reorder({ props, rows, columns: places(rect.map.width) }) : false;
}

function moveColumns(options: { props: CommandProps; step: TableStep }) {
  const { props, step } = options;
  const rect = rectOf(props.state);
  const columns = rect && shifted({ count: rect.map.width, start: rect.left, end: rect.right, step, first: 0 });
  return columns ? reorder({ props, rows: places(rect.map.height), columns }) : false;
}

function sortTable(options: { props: CommandProps; direction: SortDirection }) {
  const { props, direction } = options;
  const rect = rectOf(props.state);
  if (!rect || rect.map.height < 3) return false;
  const cells = places(rect.map.height).slice(1).map((row) => rect.table.nodeAt(rect.map.map[row * rect.map.width + rect.left]!)!);
  const choices = headerAt({ table: rect.table, column: rect.left }).attrs.options as TableOption[] | null;
  const order = sortedRows({ values: cells.map((cell) => cell.textContent), direction, order: choices?.map((option) => option.label) });
  return reorder({ props, rows: [0, ...order.map((row) => row + 1)], columns: places(rect.map.width) });
}

function setCellFill(options: { props: CommandProps; color: TableColor | null }) {
  const { props, color } = options;
  const { state, tr, dispatch } = props;
  const rect = rectOf(state);
  if (!rect) return false;
  if (dispatch) for (const pos of rect.map.cellsInRect(rect)) tr.setNodeAttribute(rect.tableStart + pos, "fill", color);
  return true;
}

function setTableLook(options: { props: CommandProps; change: TableLookChange }) {
  const { props, change } = options;
  const { tr, dispatch } = props;
  const { pos, widths, layout, borders } = change;
  const table = tr.doc.nodeAt(pos);
  if (table?.type.name !== "table") return false;
  if (!dispatch) return true;
  if (layout !== undefined) tr.setNodeAttribute(pos, "layout", layout);
  if (borders !== undefined) tr.setNodeAttribute(pos, "borders", borders);
  if (widths === undefined) return true;
  const map = TableMap.get(table);
  for (const cell of new Set(map.map)) {
    const width = widths?.[map.map.indexOf(cell) % map.width];
    tr.setNodeAttribute(pos + 1 + cell, "width", width === undefined ? null : Math.round(Math.min(COLUMN_WIDTH_MAX, Math.max(COLUMN_WIDTH_MIN, width))));
  }
  return true;
}

function headerAt(options: { table: ProseMirrorNode; column: number }) {
  const { table, column } = options;
  return table.nodeAt(TableMap.get(table).map[column]!)!;
}

/** Puts plain text in the cell at `pos`, in place of what it has. */
function setCellText(options: { tr: Transaction; pos: number; text: string | null }) {
  const { tr, pos, text } = options;
  const cell = tr.doc.nodeAt(pos)!;
  const from = pos + 2;
  const to = from + cell.firstChild!.content.size;
  if (text) tr.replaceWith(from, to, tr.doc.type.schema.text(text));
  else tr.delete(from, to);
  return from + (text?.length ?? 0);
}

function setColumnOptions(options: { props: CommandProps; choices: TableOption[] | null; renamed: ReadonlyMap<string, string> }) {
  const { props, choices, renamed } = options;
  const { state, tr, dispatch } = props;
  const rect = rectOf(state);
  if (!rect) return false;
  if (!dispatch) return true;
  const column = { left: rect.left, right: rect.left + 1 };
  const [header, ...body] = rect.map.cellsInRect({ ...column, top: 0, bottom: rect.map.height });
  tr.setNodeAttribute(rect.tableStart + header!, "options", choices);
  // From the last row up, so the cells above stay where the map says.
  for (const pos of body.reverse()) {
    const label = renamed.get(rect.table.nodeAt(pos)!.textContent);
    if (label !== undefined) setCellText({ tr, pos: rect.tableStart + pos, text: label });
  }
  return true;
}

/** The options of the one body cell the selection is in, or null: not a dropdown, the header, or several cells. */
export function selectedOptions(state: EditorState): TableOption[] | null {
  const rect = rectOf(state);
  if (!rect || rect.top === 0 || rect.bottom - rect.top !== 1 || rect.right - rect.left !== 1) return null;
  return headerAt({ table: rect.table, column: rect.left }).attrs.options as TableOption[] | null;
}

function chooseOption(options: { props: CommandProps; label: string | null }) {
  const { props, label } = options;
  const { state, tr, dispatch } = props;
  const choices = selectedOptions(state);
  if (!choices || (label !== null && !choices.some((option) => option.label === label))) return false;
  if (dispatch) {
    const rect = rectOf(state)!;
    const pos = rect.tableStart + rect.map.map[rect.top * rect.map.width + rect.left]!;
    const end = setCellText({ tr, pos, text: label });
    tr.setSelection(TextSelection.create(tr.doc, end));
  }
  return true;
}

function openOptions(view: EditorView) {
  view.dom.dispatchEvent(new CustomEvent(OPEN_OPTIONS_EVENT));
  return true;
}

/** Draws a dropdown's values as coloured labels, and opens the list in place of typing. */
function dropdownCells() {
  function labels(doc: ProseMirrorNode) {
    const found: Decoration[] = [];
    doc.descendants((table, tablePos) => {
      if (table.type.name !== "table") return !table.isTextblock;
      const options = table.child(0).children.map((header) => header.attrs.options as TableOption[] | null);
      if (options.every((each) => each === null)) return false;
      table.forEach((row, rowOffset, rowIndex) => {
        if (rowIndex === 0) return;
        row.forEach((cell, cellOffset, column) => {
          const option = options[column]?.find((each) => each.label === cell.textContent);
          if (!option) return;
          const from = tablePos + 1 + rowOffset + 1 + cellOffset + 1;
          found.push(Decoration.node(from, from + cell.firstChild!.nodeSize, { class: tableChipClass(option.color), "data-option": option.color }));
        });
      });
      return false;
    });
    return DecorationSet.create(doc, found);
  }
  const plugin: Plugin<DecorationSet> = new Plugin<DecorationSet>({
    state: {
      init: (_, state) => labels(state.doc),
      apply: (tr, before) => (tr.docChanged ? labels(tr.doc) : before),
    },
    props: {
      decorations: (state) => plugin.getState(state),
      handleTextInput: (view) => selectedOptions(view.state) !== null && openOptions(view),
    },
  });
  return plugin;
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

const lookAttribute = (options: { name: string; values: readonly string[] }) => ({
  default: null,
  parseHTML: (element: HTMLElement) => {
    const value = element.getAttribute(`data-${options.name}`);
    return value !== null && options.values.includes(value) ? value : null;
  },
  renderHTML: (attributes: Record<string, unknown>) => (attributes[options.name] == null ? {} : { [`data-${options.name}`]: String(attributes[options.name]) }),
});

export const DocumentTable = Table.extend({
  // Before the list item's Enter: a table can sit in a list.
  priority: 200,
  addAttributes() {
    return {
      ...this.parent?.(),
      layout: lookAttribute({ name: "layout", values: TABLE_LAYOUTS }),
      borders: lookAttribute({ name: "borders", values: TABLE_BORDERS }),
    };
  },
  addKeyboardShortcuts() {
    const { editor } = this;
    const newLine = () => {
      if (!isInTable(editor.state)) return false;
      if (selectedOptions(editor.state)) return openOptions(editor.view);
      // A picture or several cells: a line break would replace what is selected.
      if (!(editor.state.selection instanceof TextSelection)) return true;
      return editor.commands.setHardBreak();
    };
    /** Takes out a dropdown's whole value, not one letter of it. */
    const clearOption = () => {
      const text = editor.state.selection.$from.parent.textContent;
      return selectedOptions(editor.state)?.some((option) => option.label === text) === true && editor.commands.chooseOption(null);
    };
    // TipTap's own keys delete a table whose cells are all selected.
    const base = this.parent?.() ?? {};
    const clear = (key: "Backspace" | "Delete") => () => clearOption() || base[key]?.({ editor }) === true;
    return { ...base, "Enter": newLine, "Shift-Enter": newLine, "Backspace": clear("Backspace"), "Delete": clear("Delete") };
  },
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), tidyTables(), dropdownCells()];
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
      moveTableRow: (step) => (props) => moveRows({ props, step }),
      moveTableColumn: (step) => (props) => moveColumns({ props, step }),
      sortTable: (direction) => (props) => sortTable({ props, direction }),
      setCellFill: (color) => (props) => setCellFill({ props, color }),
      setTableLook: (change) => (props) => setTableLook({ props, change }),
      setColumnOptions: ({ options, renamed = new Map() }) => (props) => setColumnOptions({ props, choices: options, renamed }),
      chooseOption: (label) => (props) => chooseOption({ props, label }),
    };
  },
});
