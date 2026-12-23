import type { TableColor, TableLayout } from "#shared/documents/table-look";

// The classes of a table's look (decision 0081), one place for the lesson page and the editor, so both draw the same.
// Theme tokens only: they switch with light and dark mode, and the text keeps its own colour on every one of them.

export const TABLE_FILL_CLASSES: Readonly<Record<TableColor, string>> = {
  gray: "bg-accented",
  red: "bg-error/15",
  orange: "bg-secondary/15",
  yellow: "bg-warning/20",
  green: "bg-success/15",
  blue: "bg-info/15",
};

/** The colour of a dropdown's square in a menu. */
export const TABLE_SWATCH_CLASSES: Readonly<Record<TableColor, string>> = {
  gray: "text-dimmed",
  red: "text-error",
  orange: "text-secondary",
  yellow: "text-warning",
  green: "text-success",
  blue: "text-info",
};

/** A dropdown's value: a label on its option's colour. */
const CHIP = "inline-block max-w-full px-2 py-0.5 text-xs leading-4 font-medium text-highlighted border";
const CHIP_COLORS: Readonly<Record<TableColor, string>> = {
  gray: "bg-elevated border-accented",
  red: "bg-error/15 border-error/30",
  orange: "bg-secondary/15 border-secondary/30",
  yellow: "bg-warning/20 border-warning/40",
  green: "bg-success/15 border-success/30",
  blue: "bg-info/15 border-info/30",
};

export function tableChipClass(color: TableColor) {
  return `${CHIP} ${CHIP_COLORS[color]}`;
}

interface TableWidthOptions {
  hasWidths: boolean;
  layout: TableLayout | null;
}

/**
 * The table's own width. `null`: a table with no look, which each side draws its own way. With widths the columns are
 * fixed: `w-0` lets them add up to the table's width, and `w-full` stretches them to the page (past it, the box scrolls).
 */
export function tableWidthClass(options: TableWidthOptions) {
  const { hasWidths, layout } = options;
  if (layout === "fit") return "w-auto";
  if (hasWidths) return layout === "full" ? "w-full table-fixed" : "w-0 table-fixed";
  return null;
}
