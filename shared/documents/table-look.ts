// How a table looks beyond what a GFM table can say (decision 0082): column widths, page width, borders, cell colours and
// dropdown columns. Comark writes them as `::table{widths="120,200" borders="rows"}` around an ordinary Markdown table;
// a table with none of them stays plain Markdown. This file reads and writes the values. Rows and columns count from 1,
// and the header is row 1. The server stores each value as `write(read(value))`, so one look has one spelling.

/** Cell and dropdown colours. Names, never CSS: the page picks a theme token for each. */
export const TABLE_COLORS = ["gray", "red", "orange", "yellow", "green", "blue"] as const;
export type TableColor = (typeof TABLE_COLORS)[number];

/** `full`: as wide as the page. `fit`: as wide as its text. Left out: the page's width, or the sum of its `widths`. */
export const TABLE_LAYOUTS = ["full", "fit"] as const;
export type TableLayout = (typeof TABLE_LAYOUTS)[number];

/** `rows`: only the lines between rows. Left out is the same as `all`. */
export const TABLE_BORDERS = ["all", "rows", "none"] as const;
export type TableBorders = (typeof TABLE_BORDERS)[number];

/** A column's width in pixels. */
export const COLUMN_WIDTH_MIN = 48;
export const COLUMN_WIDTH_MAX = 1600;

export const TABLE_OPTIONS_MAX = 20;
export const TABLE_OPTION_LABEL_MAX = 40;

export interface TableFill {
  row: number;
  column: number;
  color: TableColor;
}

export interface TableOption {
  label: string;
  color: TableColor;
}

export interface TableDropdown {
  column: number;
  options: TableOption[];
}

export function isTableColor(value: unknown): value is TableColor {
  return (TABLE_COLORS as readonly unknown[]).includes(value);
}

/** `120,200` as numbers, or null when it isn't a list of widths. */
export function readTableWidths(value: unknown): number[] | null {
  if (typeof value !== "string" || !/^\d{1,4}(?:,\d{1,4})*$/.test(value)) return null;
  const widths = value.split(",").map(Number);
  return widths.every((width) => width >= COLUMN_WIDTH_MIN && width <= COLUMN_WIDTH_MAX) ? widths : null;
}

export function writeTableWidths(widths: readonly number[]) {
  return widths.join(",");
}

/** `2.1:blue,3.2:red` (row.column:color), or null. A cell named twice is refused. */
export function readTableFills(value: unknown): TableFill[] | null {
  if (typeof value !== "string") return null;
  const seen = new Set<string>();
  const fills: TableFill[] = [];
  for (const part of value.split(",")) {
    const match = /^([1-9]\d{0,3})\.([1-9]\d{0,2}):([a-z]{1,10})$/.exec(part.trim());
    const color = match?.[3];
    if (!match || !isTableColor(color) || seen.has(`${match[1]}.${match[2]}`)) return null;
    seen.add(`${match[1]}.${match[2]}`);
    fills.push({ row: Number(match[1]), column: Number(match[2]), color });
  }
  return fills;
}

export function writeTableFills(fills: readonly TableFill[]) {
  return [...fills]
    .sort((a, b) => a.row - b.row || a.column - b.column)
    .map(({ row, column, color }) => `${row}.${column}:${color}`)
    .join(",");
}

/** What the list itself uses, and what Markdown or an attribute would read as its own, is written `%2C`. */
const RESERVED = /[%,=;:"'{}[\]\\<>&|`]/g;

function encodeLabel(label: string) {
  return label.replace(RESERVED, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
}

function decodeLabel(text: string) {
  return text.replace(/%([2-7][0-9A-Fa-f])/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

/** A label as it is kept: one line, single spaces, as a table cell's text reads back. */
export function cleanOptionLabel(label: string) {
  return label.replace(/\s+/g, " ").trim();
}

function readOptions(text: string): TableOption[] | null {
  const options: TableOption[] = [];
  for (const part of text.split(",")) {
    const at = part.lastIndexOf("=");
    const label = cleanOptionLabel(decodeLabel(at === -1 ? part : part.slice(0, at)));
    const color = at === -1 ? "gray" : part.slice(at + 1).trim();
    if (label === "" || label.length > TABLE_OPTION_LABEL_MAX || !isTableColor(color)) return null;
    if (options.some((option) => option.label === label)) return null;
    options.push({ label, color });
  }
  return options.length <= TABLE_OPTIONS_MAX ? options : null;
}

/** `3:Not started=gray,Done=green;5:Yes=green` (column:label=color,...), or null. */
export function readTableDropdowns(value: unknown): TableDropdown[] | null {
  if (typeof value !== "string") return null;
  const dropdowns: TableDropdown[] = [];
  for (const part of value.split(";")) {
    const match = /^\s*([1-9]\d{0,2}):([^:]+)$/.exec(part);
    const options = match ? readOptions(match[2]!) : null;
    if (!match || !options || dropdowns.some((each) => each.column === Number(match[1]))) return null;
    dropdowns.push({ column: Number(match[1]), options });
  }
  return dropdowns;
}

export function writeTableDropdowns(dropdowns: readonly TableDropdown[]) {
  return [...dropdowns]
    .sort((a, b) => a.column - b.column)
    .map(({ column, options }) => `${column}:${options.map(({ label, color }) => `${encodeLabel(label)}=${color}`).join(",")}`)
    .join(";");
}

/** The one stored spelling of a table prop, or the value itself when it has only one. */
export function canonicalTableProp(options: { key: string; value: unknown }) {
  const { key, value } = options;
  if (key === "fills") return writeTableFills(readTableFills(value) ?? []);
  if (key === "dropdowns") return writeTableDropdowns(readTableDropdowns(value) ?? []);
  return value;
}

interface TableLookFit {
  /** The table's props, read or not. A value that can't be read is another check's problem. */
  look: Readonly<Record<string, unknown>>;
  /** How many cells each row has, the header first. */
  cells: readonly number[];
}

/**
 * The props that don't fit their table: a width per column or none, no widths with `fit` (its columns are as wide as their
 * text), and colours and dropdowns only where the table has a cell. The server refuses them and the editor locks the
 * table, both from here.
 */
export function misfitTableProps(options: TableLookFit) {
  const { look, cells } = options;
  const columns = cells[0] ?? 0;
  const misfits: ("widths" | "fills" | "dropdowns")[] = [];
  const widths = readTableWidths(look.widths);
  if (widths && (widths.length !== columns || look.layout === "fit")) misfits.push("widths");
  if (readTableFills(look.fills)?.some(({ row, column }) => column > (cells[row - 1] ?? 0))) misfits.push("fills");
  if (readTableDropdowns(look.dropdowns)?.some(({ column }) => column > columns)) misfits.push("dropdowns");
  return misfits;
}
