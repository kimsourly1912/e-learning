import type { DropdownMenuItem } from "@nuxt/ui";
import type { Editor } from "@tiptap/core";
import { TABLE_SWATCH_CLASSES } from "#shared/documents/table-classes";
import { TABLE_COLORS } from "#shared/documents/table-look";
import type { TableBorders, TableColor, TableLayout, TableOption } from "#shared/documents/table-look";
import type { ColumnAlign } from "./table-commands";
import { COLUMN_WIDTH_PRESETS } from "./table-widths";

// What a table's menus hold (M24, decision 0081): the grips', the cell's (right-click, Shift+F10 or the bar) and the
// table's own. Each item acts on the selected cells, and asks the editor's commands whether it can.

type PlainCommand = "addRowBefore" | "addRowAfter" | "addColumnBefore" | "addColumnAfter" | "deleteRow" | "deleteColumn" | "deleteTable";

/** What the menus need to know about the selected cell and its column. */
export interface TableMenuContext {
  editor: Editor;
  align: ColumnAlign;
  fill: TableColor | null;
  options: TableOption[] | null;
  /** Sets the width of the selected columns, in pixels or to their text. */
  setWidth: (width: number | "fit") => void;
  distribute: () => void;
  editOptions: () => void;
}

export interface TableLookContext {
  layout: TableLayout;
  /** The columns have widths of their own that add up to the table's. */
  custom: boolean;
  borders: TableBorders;
  setLayout: (layout: TableLayout) => void;
  setBorders: (borders: TableBorders) => void;
  distribute: () => void;
}

/** What a new dropdown starts with. */
export const STATUS_OPTIONS: readonly TableOption[] = [
  { label: "Not started", color: "gray" },
  { label: "In progress", color: "blue" },
  { label: "Blocked", color: "red" },
  { label: "Done", color: "green" },
];

export const colorName = (color: TableColor) => color.charAt(0).toUpperCase() + color.slice(1);
const swatch = (color: TableColor) => ({ icon: "i-lucide-square", ui: { itemLeadingIcon: TABLE_SWATCH_CLASSES[color] } });

interface CommandItemOptions {
  editor: Editor;
  label: string;
  icon: string;
  name: PlainCommand;
}

function plain(options: CommandItemOptions): DropdownMenuItem {
  const { editor, label, icon, name } = options;
  return {
    label,
    icon,
    color: name.startsWith("delete") ? "error" : undefined,
    disabled: !editor.can()[name](),
    onSelect: () => void editor.chain().focus()[name]().run(),
  };
}

export function insertRowItems(editor: Editor): DropdownMenuItem[] {
  return [
    plain({ editor, label: "Insert a row above", icon: "i-lucide-arrow-up-to-line", name: "addRowBefore" }),
    plain({ editor, label: "Insert a row below", icon: "i-lucide-arrow-down-to-line", name: "addRowAfter" }),
  ];
}

export function insertColumnItems(editor: Editor): DropdownMenuItem[] {
  return [
    plain({ editor, label: "Insert a column left", icon: "i-lucide-arrow-left-to-line", name: "addColumnBefore" }),
    plain({ editor, label: "Insert a column right", icon: "i-lucide-arrow-right-to-line", name: "addColumnAfter" }),
  ];
}

export function moveRowItems(editor: Editor): DropdownMenuItem[] {
  return [
    { label: "Move row up", icon: "i-lucide-arrow-up", disabled: !editor.can().moveTableRow("back"), onSelect: () => void editor.chain().focus().moveTableRow("back").run() },
    { label: "Move row down", icon: "i-lucide-arrow-down", disabled: !editor.can().moveTableRow("forward"), onSelect: () => void editor.chain().focus().moveTableRow("forward").run() },
  ];
}

export function moveColumnItems(editor: Editor): DropdownMenuItem[] {
  return [
    { label: "Move column left", icon: "i-lucide-arrow-left", disabled: !editor.can().moveTableColumn("back"), onSelect: () => void editor.chain().focus().moveTableColumn("back").run() },
    { label: "Move column right", icon: "i-lucide-arrow-right", disabled: !editor.can().moveTableColumn("forward"), onSelect: () => void editor.chain().focus().moveTableColumn("forward").run() },
  ];
}

export function sortItems(editor: Editor): DropdownMenuItem[] {
  return [
    { label: "Sort ascending", icon: "i-lucide-arrow-down-a-z", disabled: !editor.can().sortTable("ascending"), onSelect: () => void editor.chain().focus().sortTable("ascending").run() },
    { label: "Sort descending", icon: "i-lucide-arrow-down-z-a", disabled: !editor.can().sortTable("descending"), onSelect: () => void editor.chain().focus().sortTable("descending").run() },
  ];
}

export function alignItems(context: Pick<TableMenuContext, "editor" | "align">): DropdownMenuItem[] {
  const { editor, align: current } = context;
  return (["left", "center", "right", null] as const).map((align) => ({
    label: align === null ? "No alignment" : `Align ${align}`,
    type: "checkbox",
    checked: current === align,
    onUpdateChecked: () => void editor.chain().focus().setColumnAlign(align).run(),
  }));
}

export function fillItem(context: Pick<TableMenuContext, "editor" | "fill">): DropdownMenuItem {
  const { editor, fill } = context;
  const set = (color: TableColor | null) => void editor.chain().focus().setCellFill(color).run();
  return {
    label: "Fill color",
    icon: "i-lucide-paint-bucket",
    children: [
      { label: "No fill", type: "checkbox", icon: "i-lucide-ban", checked: fill === null, onUpdateChecked: () => set(null) },
      ...TABLE_COLORS.map((color) => ({ label: colorName(color), type: "checkbox" as const, ...swatch(color), checked: fill === color, onUpdateChecked: () => set(color) })),
    ],
  };
}

export function widthItem(context: Pick<TableMenuContext, "setWidth" | "distribute">): DropdownMenuItem {
  const { setWidth, distribute } = context;
  return {
    label: "Column width",
    icon: "i-lucide-move-horizontal",
    children: [
      [
        ...COLUMN_WIDTH_PRESETS.map(({ label, width }) => ({ label, onSelect: () => setWidth(width) })),
        { label: "Fit to text", onSelect: () => setWidth("fit") },
      ],
      [{ label: "Distribute columns evenly", onSelect: distribute }],
    ],
  };
}

export function dropdownItem(context: Pick<TableMenuContext, "editor" | "options" | "editOptions">): DropdownMenuItem {
  const { editor, options, editOptions } = context;
  const set = (choices: TableOption[] | null) => void editor.chain().focus().setColumnOptions({ options: choices }).run();
  return {
    label: "Dropdown",
    icon: "i-lucide-chevrons-up-down",
    children: options
      ? [{ label: "Edit options", icon: "i-lucide-pencil-line", onSelect: editOptions }, { label: "Remove dropdown", icon: "i-lucide-x", onSelect: () => set(null) }]
      : [{ label: "Status", icon: "i-lucide-list-checks", onSelect: () => set([...STATUS_OPTIONS]) }, { label: "Your own options", icon: "i-lucide-pencil-line", onSelect: editOptions }],
  };
}

export const deleteRowItem = (editor: Editor) => plain({ editor, label: "Delete row", icon: "i-lucide-trash-2", name: "deleteRow" });
export const deleteColumnItem = (editor: Editor) => plain({ editor, label: "Delete column", icon: "i-lucide-trash-2", name: "deleteColumn" });
export const deleteTableItem = (editor: Editor) => plain({ editor, label: "Delete table", icon: "i-lucide-trash", name: "deleteTable" });

export function lookItems(context: TableLookContext): DropdownMenuItem[][] {
  const { layout, custom, borders, setLayout, setBorders, distribute } = context;
  const border = (value: TableBorders, label: string): DropdownMenuItem => ({ label, type: "checkbox", checked: borders === value, onUpdateChecked: () => setBorders(value) });
  return [
    [
      { label: "Width", type: "label" },
      { label: "Fit to text", type: "checkbox", checked: layout === "fit", onUpdateChecked: () => setLayout("fit") },
      { label: "Full page width", type: "checkbox", checked: layout === "full" && !custom, onUpdateChecked: () => setLayout("full") },
      { label: "Distribute columns evenly", onSelect: distribute },
    ],
    [{ label: "Borders", type: "label" }, border("all", "All borders"), border("rows", "Row lines only"), border("none", "No borders")],
  ];
}

export function columnMenu(context: TableMenuContext): DropdownMenuItem[][] {
  const { editor } = context;
  return [
    insertColumnItems(editor),
    moveColumnItems(editor),
    sortItems(editor),
    alignItems(context),
    [fillItem(context), widthItem(context), dropdownItem(context)],
    [deleteColumnItem(editor), deleteTableItem(editor)],
  ];
}

export function rowMenu(context: TableMenuContext): DropdownMenuItem[][] {
  const { editor } = context;
  return [insertRowItems(editor), moveRowItems(editor), [fillItem(context)], [deleteRowItem(editor), deleteTableItem(editor)]];
}

/** The cell's menu, which has everything: the way in for a keyboard, a screen reader and a touch screen. */
export function cellMenu(context: TableMenuContext & { look: TableLookContext }): DropdownMenuItem[][] {
  const { editor, look } = context;
  return [
    [...insertRowItems(editor), ...insertColumnItems(editor)],
    [
      { label: "Move", icon: "i-lucide-move", children: [...moveRowItems(editor), ...moveColumnItems(editor)] },
      ...sortItems(editor),
    ],
    [
      { label: "Alignment", icon: "i-lucide-text-align-start", children: alignItems(context) },
      fillItem(context),
      widthItem(context),
      dropdownItem(context),
      { label: "Table layout", icon: "i-lucide-sliders-horizontal", children: lookItems(look) },
    ],
    [deleteRowItem(editor), deleteColumnItem(editor), deleteTableItem(editor)],
  ];
}

export function optionItems(options: { editor: Editor; choices: readonly TableOption[]; current: string; editOptions: () => void }): DropdownMenuItem[][] {
  const { editor, choices, current, editOptions } = options;
  const choose = (label: string | null) => void editor.chain().focus().chooseOption(label).run();
  return [
    choices.map(({ label, color }) => ({ label, type: "checkbox" as const, ...swatch(color), checked: label === current, onUpdateChecked: () => choose(label) })),
    [
      { label: "Clear", icon: "i-lucide-x", disabled: current === "", onSelect: () => choose(null) },
      { label: "Edit options", icon: "i-lucide-pencil-line", onSelect: editOptions },
    ],
  ];
}
