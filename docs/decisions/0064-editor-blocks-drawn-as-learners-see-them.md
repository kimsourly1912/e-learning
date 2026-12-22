# 0064: Editor blocks are drawn as learners see them, with controls on hover

Status: accepted (2026-12-22, owner's choice). M24; the page around the blocks is M25.

## Context

Every block that isn't text sits in a frame (`BlockFrame.vue`): a grey strip with its name, a row of form fields, then
the content. The editor reads as a stack of forms, not as the lesson. Code has no colours while it is edited, a diagram
shows its Mermaid text above its drawing, and a table has no way to add a row or column with the mouse. The owner wants
the feel of Claude Docs: the page looks finished while you write, and tools show only where you point.

## Decision

- **A block bar, not a form.** On hover or select a block shows a small bar: its settings in a popover (the same
  `BlockProps` form, from the catalog) and its own actions. The header strip and field row go. The problems under a
  block stay.
- **Tables stay within Markdown.** TipTap's row and column commands keep their names and get our rules
  (`table-commands.ts`): the first row is always the header, so it can't be deleted or turned off and "Insert a
  row above" is refused on it (owner, Dec 22); deleting the last body row or the last column deletes the table; a column has one alignment, which new rows
  take. No column widths: a Markdown table can't store one, so columns share the width.
- **Code has the learner's colours while it is edited.** Shiki runs in the browser with the server's grammars and
  themes, as ProseMirror decorations (`code-colors.ts`): they are never in the document, so never in a save. Only the
  block that changed is highlighted again, after a short pause. A language that can't load shows plain text.
- **Diagrams are drawn first.** "Edit diagram" shows the Mermaid text beside the drawing, with an error that names the
  author's own line (`check-diagram.ts`). Three starters (flowchart, sequence, ERD) are catalog variants of the code
  block. They go in with their words, unlike every other block, because they are there to be changed.
- **The look stays the app's:** Inter and the lesson page's styles.
- Shiki and Mermaid load on demand. CI checks each build for them in learner pages (`scripts/check-client-chunks.ts`).

## Alternatives

- **A new editor library.** It needs new converters, and the converters are where an author's work can be lost.
- **Keep the frames** and restyle them. The form is what feels heavy, not its colours.
- **Column widths in lesson/v1.** An addition the format rules allow, but other Markdown tools and agents wouldn't
  understand it.
- **Highlight on the server** while typing: a request at each pause, and Worker CPU, for colours only the author sees.

## Consequences

- lesson/v1 gains three entries in its manifest and no syntax. No migration, and the server checks every save as before.
- The language list, grammars and theme names live in `shared/documents`, so the editor and the server can't differ.
- `check-diagram.ts` follows how Mermaid 12.4.1 strips comments and settings before it counts lines. Its tests run the
  real Mermaid, so an upgrade that changes this fails them.
