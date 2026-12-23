import type { DocumentTreeNode } from "#shared/documents";
import { TABLE_FILL_CLASSES, tableChipClass } from "#shared/documents/table-classes";
import { TABLE_LAYOUTS, readTableDropdowns, readTableFills, readTableWidths } from "#shared/documents/table-look";
import type { TableLayout } from "#shared/documents/table-look";

// A table's look on the lesson page (decision 0081): the values on the `table` element become its cells' classes. They
// are read with the server's own rules, so a value changed in storage gives a plain table and never a class or a style of
// its own. A table with no look comes back as it is.

type ElementNode = Exclude<DocumentTreeNode, string>;

/** Over Nuxt UI's cell borders (all four sides). */
const BORDER_CLASSES: Readonly<Record<string, string>> = { rows: "border-x-0 first:border-s-0", none: "border-0 first:border-s-0" };

const isElement = (node: DocumentTreeNode): node is ElementNode => typeof node !== "string";
const childrenOf = (node: ElementNode) => node.slice(2) as DocumentTreeNode[];

function textOf(node: DocumentTreeNode): string {
  return typeof node === "string" ? node : childrenOf(node).map(textOf).join("");
}

export function styledTable(table: ElementNode): ElementNode {
  const [tag, props = {}, ...sections] = table as [string, Record<string, unknown> | undefined, ...DocumentTreeNode[]];
  const { widths: rawWidths, layout: rawLayout, borders, fills, dropdowns, ...rest } = props;
  if (rawWidths === undefined && rawLayout === undefined && borders === undefined && fills === undefined && dropdowns === undefined) return table;

  const colors = new Map((readTableFills(fills) ?? []).map(({ row, column, color }) => [`${row}.${column}`, color]));
  const options = new Map((readTableDropdowns(dropdowns) ?? []).map((dropdown) => [dropdown.column, dropdown.options]));
  const borderClass = typeof borders === "string" && Object.hasOwn(BORDER_CLASSES, borders) ? BORDER_CLASSES[borders] : undefined;

  function cell(place: { node: ElementNode; row: number; column: number }): ElementNode {
    const { node, row, column } = place;
    const color = colors.get(`${row}.${column}`);
    const children = childrenOf(node);
    const text = children.map(textOf).join("");
    const chosen = row > 1 ? options.get(column)?.find((option) => option.label === text) : undefined;
    const classes = [borderClass, color && TABLE_FILL_CLASSES[color]].filter(Boolean).join(" ");
    return [
      node[0],
      classes ? { ...node[1], class: classes } : { ...node[1] },
      ...(chosen ? [["span", { class: tableChipClass(chosen.color) }, ...children] as ElementNode] : children),
    ];
  }

  let row = 0;
  let columns = 0;
  const styled = sections.map((section) => (isElement(section)
    ? [section[0], section[1], ...childrenOf(section).map((line) => {
      if (!isElement(line)) return line;
      row += 1;
      const at = row;
      const cells = childrenOf(line);
      if (at === 1) columns = cells.length;
      return [line[0], line[1], ...cells.map((each, index) => (isElement(each) ? cell({ node: each, row: at, column: index + 1 }) : each))] as ElementNode;
    })] as ElementNode
    : section));

  const widths = readTableWidths(rawWidths);
  const look: Record<string, unknown> = { ...rest };
  // One width per column, or the browser would add columns.
  if (widths?.length === columns) look.widths = widths;
  if (TABLE_LAYOUTS.includes(rawLayout as TableLayout)) look.layout = rawLayout;
  return [tag, look, ...styled];
}
