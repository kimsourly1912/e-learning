# 0053. One visual lesson editor: no Markdown box, locked parts, a learner preview

Accepted on 2026-12-18 (owner). Changes [0051](0051-visual-lesson-editor.md), which kept the Markdown text box as a
fallback and opened a lesson visually only when it came back byte for byte.

## Context

Most authors don't know Markdown. With two editors they met it anyway: "Edit as Markdown", a lesson that opened in the
text box because of a small spelling difference, and things that looked different in each place. For example, a task
showed as a bullet in the editor and as a checkbox in the reader. The byte-for-byte rule sent whole lessons to the text box
for differences the reader never shows (`* item` for `- item`, `__bold__` for `**bold**`).

## Decision

- **One editor.** The document lesson is edited only in the visual editor. The Markdown box, its Insert menu and its
  snippet list are removed. Markdown stays the stored format and the server's rules don't change.
- **Same content, not same bytes.** A lesson opens editable when the editor's Markdown parses to the same Comark tree as
  the stored text (`openDocument`, `sameTree`). A save writes the canonical spelling, which reads the same.
- **Locked parts.** A top-level block the editor can't hold without changing it (a component it doesn't draw, a style
  it would give to other text, a node TipTap's schema refuses) opens as a locked block. It keeps its Comark nodes and
  is written back exactly. The author can move or delete it, not edit it. A note above the editor says how many parts
  are locked. If the blocks can't be opened one by one, every block is locked: a lesson always opens and nothing is
  lost.
- **Tasks are checkboxes in the editor** too, and Enter after a task starts a new, unticked task. The reader shows the
  box without a bullet.
- **Preview as learner.** A header button shows the editor's current, unsaved text through `lesson.previewDocument`,
  the same check a save runs, with the server's problems listed.

Changed on 2026-12-24 (owner: "fix links"): styles and a link around exactly the same text count as the same content in any
order, so `**[a](...)**` and `~~**a**~~` open editable. They were locked, though AI-written lessons use them often and
learners see no difference. A save after an edit writes one order, `[**a**](...)`. Another address, setting, text or
extent of a style still locks the part.

## Alternatives

- Refuse to open a lesson the editor can't hold, and ask an admin to fix it. A lesson would be blocked for a single
  block, and authors couldn't fix it themselves.
- Keep the Markdown box behind an "advanced" switch. It keeps the two-editor confusion and its tests and docs, for
  very few authors.

## Consequences

- An author can't write a component the catalog doesn't offer. New blocks go into the catalog
  ([markdown-lessons.md](../markdown-lessons.md#how-to-add-a-block)).
- A lesson saved after editing may have a different spelling than before, never different content. The server stays
  the judge of every save.
- `pnpm editor:round-trip <env>` now reports lessons that would open with locked parts.
- Import .md ([0052](0052-public-lesson-format-v1.md)): a body with a block the editor can't hold loads with that
  block locked and the server's problem listed, instead of going to the Markdown box.
- Tests: `test/unit/visual-editor/guards.test.ts` (locked parts, spelling-only differences),
  `app/features/authoring/tests/LessonBodyEditor.test.ts`, `test/e2e/visual-editor.spec.ts`.
