# 0051. A visual lesson editor that reads and writes Markdown through Comark

Accepted on 2026-12-18 (owner's design, M17). Replaces the "source editor only" choice of Dec 16 in
[markdown-lessons.md](../markdown-lessons.md#editor-experience). Builds on [0046](0046-markdown-document-lessons.md).

## Context

Authors write document lessons in a Markdown text box (M15). Many authors don't know Markdown. On Dec 16 a visual
editor was turned down because UEditor's Markdown mode uses `@tiptap/markdown` (the `marked` parser), which doesn't
know `::tip`, `::tabs` or the other components and drops what it doesn't know on save. Nuxt Studio (MIT) has since
shown, on the same stack, that TipTap can be fed from Comark's own tree instead.

## Decision

- **One parser.** The browser parses the stored Markdown with the same Comark settings the server uses
  (`shared/documents/markdown.ts`). `comarkToTiptap` turns the tree into TipTap JSON; on save, `tiptapToComark`
  builds the tree again and Comark's `renderMarkdown` writes the Markdown. `@tiptap/markdown` and `marked` are not used.
- **What is stored doesn't change.** Canonical Markdown in `document_body`, checked by the server allowlist on every
  save. Same save API, `expectedVersion` and 409, render tree and learner pages.
- **One block catalog** (`shared/documents/blocks/`): plain data per block (tags, props with Valibot rules, children,
  label, icon, slash keywords, snippet). The allowlist, the text box's Insert menu, the editor schema and the slash
  menu read it. The server adds only what it alone can check (`SERVER_RULES`); a test fails when the two disagree.
- **Our own small converters** in `app/features/documents/editor/`, covering only the allowlist (Nuxt Studio's
  converters read as a guide, not copied). Callouts, tabs and the other components are generated nodes from the
  catalog. Task items are list items with a `checked` attribute (they mix with plain items in one list, as in
  Markdown); lists keep a `tight` attribute; images are inline, as Markdown has them.
- **The editor never drops or rewrites.** A lesson opens in the visual editor only when its Markdown comes back byte
  for byte through the converters and TipTap's schema (`openDocument`). Otherwise it stays in the text box with the
  reason. Tested on a fixture per block and on every staging lesson (a saved snapshot, refreshed with
  `pnpm editor:round-trip staging --write`). A save checks the same way in reverse (`documentToMarkdown`): it first
  takes out what Markdown can't hold and nobody would miss (`normalizeDocument`: line breaks at a line's edge, spaces
  at the edge of a line or of bold text, empty paragraphs and headings), then reads the written Markdown back and
  refuses the save, with the block, if it wouldn't open as the same document (bold Markdown can't write where it sits,
  a line break in a table cell).
- **Loaded only where used.** TipTap and the parser load on the author lesson page only, lazily (a test checks no
  other app file imports them). TipTap 3.35.2 was already installed by `@nuxt/ui` 4.13.1 (a peer, not importable);
  the packages used are now direct dependencies pinned to 3.35.2, one copy of ProseMirror.

## Alternatives

- **UEditor's Markdown mode** (`@tiptap/markdown`): loses components on save. Refused on Dec 16 for that reason.
- **Store TipTap JSON** (the pre-M15 format): two formats to check and render, and the public pages and the
  allowlist are built on Markdown. Refused.
- **Nuxt Studio's converters as a dependency or copied whole**: about 1,100 lines for MDC features we refuse (slots,
  bindings, spans, emoji, frontmatter). Our two converters are about 550 lines for exactly the allowlist.

## Consequences

- Known gaps, which keep a lesson in the text box (never lost): two marks over exactly the same text, written in the
  other order than the editor writes them (`**[a](url)**`, `~~**a**~~`, `~~*a*~~`; the editor writes link outside
  bold outside italic outside strike); a list item that starts with a code block, quote or list instead of text;
  video props in another order than provider, id, title. None is in staging's lessons today.
- The editor can't write what the allowlist refuses: a task item in a numbered list, a task item with two
  paragraphs, merged table cells. The converter reports them instead of writing them.
- A new block is added in the catalog, its server rule, a fixture and (if it is a component) nothing else in the
  editor: see "How to add a block" in markdown-lessons.md.
- The Worker grows by the catalog (about 2 KB gzip); learner pages don't change.

## Part B (the screens)

- The editor opens in `app/features/authoring/LessonBodyEditor.vue`, which loads TipTap, the parser and `VisualEditor.vue`
  with `import()` only when a document lesson opens. A lesson that doesn't round-trip, or whose editor fails to load,
  opens in the Markdown box with the reason. "Edit as Markdown" and back run the same checks as opening and saving.
- The page asks the editor for the Markdown at save time (`collect()`): an untouched editor gives back the saved text, and
  a save with no change in the fields or the text sends nothing (a toast says so). The Save button stays; no auto-save.
- A server problem names an element, not a position, so it goes on the blocks of that tag (narrowed to the ones whose own
  props fail the catalog's check); a save-check refusal names its top-level block by number. Both are decorations that
  the node views read, shown in a polite live region on the block and counted in one under the editor.
- Pasted Markdown that the lesson can't hold is pasted as plain text with a notice, so nothing is dropped.
