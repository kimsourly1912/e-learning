# 0082. Tables have a look: widths, borders, colours, dropdowns and line breaks

Accepted on 2026-12-23 (owner's request: tables that work like the ones in Claude). Replaces "no column widths" in
[0064](0064-editor-blocks-drawn-as-learners-see-them.md); its other table rules stay.

## Context

A table could only hold what a GFM table can: text and one alignment per column. Authors want to resize columns, colour
cells, choose a status from a list, sort, and press Enter for a new line in a cell.

## Decision

- **A look is `::table{...}` around the same Markdown table**, the form Comark already writes for a table with props:
  `widths="120,200"` (pixels), `layout` (`full`, `fit`), `borders` (`all`, `rows`, `none`), `fills="2.1:blue"`
  (row.column, the header is row 1) and `dropdowns="3:To do=gray,Done=green"`. A table with no look is written as plain
  Markdown, so no stored lesson changes. The text of a dropdown's cell is its option's words: any other Markdown reader
  shows a normal table.
- **Names, never CSS.** Colours are six names. The page maps each to a theme token (`shared/documents/table-classes.ts`),
  so they work in dark mode. The server checks each value against `shared/documents/table-look.ts` and stores one
  spelling. The learner's page reads the values with the same rules and makes the classes itself (`table-tree.ts`).
- **`<br>` in a cell is a line break**, in a cell only. Raw HTML stays off. The words `<br>` were always stored as
  `\<br>`, so a stored lesson keeps them.
- **lesson/v1 only grows** ([0052](0052-public-lesson-format-v1.md)): new optional props, no migration, and the render
  tree's format number stays.
- **In the editor the look sits on the cells** (`width`, `fill`, `options`), so it moves with a row or column. On save it
  goes back to the table's props. Commands: `table-commands.ts`; menus: `table-menus.ts`.
- **Sorting is one edit to the text**, not a saved setting: the header stays, whole rows move, empty cells go last, and a
  dropdown sorts in the order of its options.
- **Every pointer control has another way in.** Shift+F10 or the "Table actions" button opens the right-click menu; the
  resize line is a `separator` that takes the arrow keys. Shift+right-click still opens the browser's own menu.

## Alternatives

- **Attributes on each cell** (`{fill="blue"}`): other Markdown readers would show them as text in the cell.
- **A new block for these tables**: authors would choose between two tables, and an old one couldn't be resized.
- **Dropdowns per cell**: the options would be repeated in each cell. A column has one list, as it has one alignment.

## Consequences

- The server refuses a look that doesn't fit its table: not one width per column, a colour or a dropdown at a place the
  table doesn't have, or `widths` with `layout="fit"`. Whoever adds or removes a row or column in a file changes the
  props too. The editor uses the same rule (`misfitTableProps`). Strict from the start: lesson/v1 only grows, so a value
  that passes today couldn't be refused later.
- A table inside a task item can't have a look: Markdown can't write a `::block` there. The save says so.
- Comments and reactions on cells are not built ([open questions](../open-questions.md)).
