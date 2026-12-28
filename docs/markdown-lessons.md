# Public docs-style lessons: spec and session plan

Copied from the Claude Doc on Dec 16, 2026. This file is now the copy agents read.

## Changed by the spike (read first)

The spike ([spikes/markdown-documents.md](spikes/markdown-documents.md)) and the owner's answers to it (Dec 16)
change these parts of the text below. Where they differ, this list wins; the text below is kept as written.

1. **Refuse, don't strip (Decided).** A save with anything not on the allowlist is refused, and the response lists
   every problem. Nothing is removed silently. This replaces "removed on save", "drop unknown tags",
   "return what was removed" and "shows what the server removed" below. The preview procedure returns the same list.
2. **Highlight on save, not on read; the tree is stored in R2.** The first highlight in a new isolate costs 270 to
   680 ms CPU, so parse, check and highlight on save (and in preview). The highlighted tree is stored in R2, keyed by
   lesson id, `version` and a format number (raised when the tree format changes). A save or a lesson delete removes
   the old copies. A page render reads the tree; it never loads the parser or Shiki. A missing tree is rebuilt from
   the Markdown. D1 keeps only Markdown. Not the Cache API.
3. **Shiki with precompiled grammars.** `shiki/core` with `@shikijs/langs-precompiled` and the raw JavaScript
   engine, called by our own code; not `@comark/plugin-shiki`.
4. **Our own light code block (Decided).** Code blocks render with our own component (filename, copy button, the
   same look), not Nuxt UI's `ProsePre`. Other components stay Nuxt UI prose components.
5. **Targets (Decided).** For the long lesson: warm render under 30 ms CPU, first render in a new isolate under
   150 ms, preview under 300 ms. Added Worker size under 3 MB compressed (measured: +381 KiB gzip). These replace
   the 50 ms and 15 ms in the Performance table.
6. **The migration rebuilds 6 tables, by hand.** On D1 `lessons` can't be rebuilt alone, even with
   `defer_foreign_keys`: the migration rebuilds `lessons`, `questions`, `exam_try_questions`, `course_progress`,
   `lesson_progress` and `quiz_attempts` together, and is written by hand, not generated.
7. **Underline (Decided).** The converter drops underline and keeps the text.
8. **Components are block-only.** Only the block syntax (`::note`, `:::tabs-item`) is parsed; inline `:name` and
   `[text]{...}` stay text.
9. **`id` on `video-embed`.** The "never allowed `id`" rule means the HTML attribute. `video-embed`'s `id` is a prop
   of `LessonVideoEmbed`, checked against the provider's pattern, and never reaches the HTML as an `id`.
10. **Migration values and slugs.** The converted Markdown and the lesson slugs are built from each environment's data
    (staging first) just before its deploy and written into the migration as values. A `batch_guard` row stops the
    migration if any document lesson is missing or its `version` changed since the values were built. This replaces
    the one-off task in "Migration of existing documents".
11. **Slugs of already-published courses.** M16's deploy locks the slugs (`slug_locked_at`) of lessons in courses that
    are already published.
12. **Image keys.** M15 reads a lesson's image keys from its stored Markdown with a strict pattern
    (`/files/lesson-images/<lessonId>/<uuid>.<ext>`), replacing the 7 places that parse the old JSON. M16 lets
    visitors load the images of public document lessons.
13. **Learner state.** For a signed-in learner, M16's learner state read calls `openLesson`, so Continue keeps
    updating as it does in the player.
14. **Unknown code language is refused** (part of item 1), not shown as plain text. The one automatic change to the
    author's text is `#` to `##`; everything else that isn't allowed is refused.
15. **No second layer from Comark's `security` plugin.** Default plugins are off; our allowlist is the one check.
16. **Column name:** `document_body` stays the column name (now holding Markdown).
17. **Vimeo thumbnail.** YouTube shows its thumbnail; Vimeo shows a plain play button unless a thumbnail source that
    needs no API call is found in M16.
18. **Old player links in unpublished courses.** `/learn/<course>/<lessonId>` for a document in a course that is not
    published still opens the player (no redirect to a public page that doesn't exist).
19. **spec.md "ads never appear in lessons, quizzes or exams"** (Privacy) is updated in M16 too: document lessons
    become ad pages.

Dec 16, 2026

Document lessons become public, docs-style pages written in Markdown, built in one spike and two milestones (5 sessions). Courses, quizzes, the exam, certificates, points and boards stay as they are.

Each item below is marked **Decided** (the owner chose it), **Proposed** (my default, change it if you disagree) or **Verify** (the spike or a session must prove it). Repo state read: main at 215bcaa (Dec 16, 2026).

## Goals and non-goals

**Goals**

- **Decided:** a Document lesson is one rich page, like the Nuxt, TanStack or Docus docs: text, code, prompts, links, images, video embeds, diagrams, callouts, tabs, steps and tables.
- **Decided:** the database stores only Markdown (Comark syntax: Markdown plus `::component` blocks).
- **Decided:** document lessons are readable and indexable without an account, like W3Schools.
- **Decided:** an account is still needed to save progress, use Mark as complete, take quizzes and the exam, and earn points and certificates.
- **Decided:** each lesson gets a readable address that is locked once it is public.
- **Decided:** ads may show on document lessons.

**Non-goals**

- **Decided:** no new lesson types and no separate resources library. Video and quiz stay their own types.
- **Decided:** no Nuxt Content or Docus. Lessons stay in D1, not in git. We borrow their engine (Comark and Nuxt UI prose components) only.
- **Decided:** no ads on the video player, quizzes or the exam.
- **Proposed:** no comments, search inside lessons, translations or AI chat on lesson pages in this work.
- **Proposed:** no raw HTML, ever. Not even for the author.

## Markdown dialect and allowed components

The author writes CommonMark and GFM plus a short list of components. Anything not on the list is removed on save (see Validation). **Replaced:** see "Changed by the spike", item 1. Every component maps to a Nuxt UI 4 prose component that already ships in the app, except two small ones we write.

**Plain Markdown (Proposed)**

| Element | Allowed | Rule |
| --- | --- | --- |
| Headings | `##` to `####` | `#` is the lesson title, so it is turned into `##` |
| Text | paragraphs, bold, italic, strike, inline code, hard break |  |
| Lists | bullet, numbered, nested | GFM task lists render read-only |
| Quote, divider | `>` and `---` |  |
| Tables | GFM tables, or `::table{...}` around one for its look ([0082](decisions/0082-tables-with-a-look.md)) | text and inline marks only in cells; `<br>` is a line break there |
| Links | `https:`, `http:`, `mailto:` and site paths starting `/courses/` | no `javascript:` or `data:` |
| Images | `![alt](/files/lesson-images/<lessonId>/<uuid>-<width>x<height>.webp)` | own lesson's uploads only, alt text required; optional `{width="60"}` after it, 20 to 100 percent of the text ([0063](decisions/0063-image-card-size-and-no-description-field.md)) |
| Code blocks | fenced, with language, optional `[filename]` and line highlights | language from a fixed list, unknown ones shown as plain text **Replaced:** see "Changed by the spike", item 14. |
| Diagrams | a fenced block with language `mermaid` | drawn in the browser only |

**Components (Proposed)**

| Syntax | Renders with | Allowed attributes |
| --- | --- | --- |
| `::note`, `::tip`, `::warning`, `::caution` | ProseNote, ProseTip, ProseWarning, ProseCaution | none |
| `::tabs` with `:::tabs-item` | ProseTabs, ProseTabsItem | `label` on each item (text, 40 chars) |
| `::code-group` | ProseCodeGroup | none (labels come from code block filenames) |
| `::steps` | ProseSteps | `level` = 2, 3 or 4 |
| `::prompt` | ProsePrompt (Copy button) plus the prompt text shown under it (`LessonPrompt`) | `description` (text, 120 chars) |
| `::collapsible` | ProseCollapsible | `name` (text, 40 chars) |
| `::video-embed` | own `LessonVideoEmbed` | `provider` = `youtube` or `vimeo`, `id` matching that provider's id pattern, `title` (text, 120 chars) |

**Never allowed (Proposed):** raw HTML tags, `class`, `style`, `ui`, `id`, event attributes, `{.class}` attribute syntax, `:binding` props, YAML frontmatter, and any component not in the table. Decided (owner, Dec 16): prompts show the Copy button and the prompt text on the page (answered later the same day); ProsePrompt's "open in Cursor, Windsurf or Claude" buttons stay off.

**Verify:** each Nuxt UI prose component renders correctly when Comark passes it the props above, and none of them needs the `@nuxt/content` peer dependency.

Example of a stored lesson:

```markdown
## Write a spec first

A spec tells the AI what to build.

::tip
Keep the first spec under one page.
::

::prompt{description="Ask the AI for a spec"}
Write a one-page spec for a to-do app. List the screens and the data.
::

::video-embed{provider="youtube" id="a1B2c3D4e5F" title="Writing a spec"}
::
```

## Storage and migration

The `lessons` table keeps one text column for the document, now holding canonical Markdown instead of TipTap JSON. Nothing derived from it is stored in D1.

**Schema changes (Proposed)**

| Change | Detail |
| --- | --- |
| `document_body` | Holds Markdown. The `json_valid` check is replaced by `length(document_body) <= 100000`. The rule "document lessons have a body, others don't" stays. |
| `slug` (new) | Lowercase letters, numbers and hyphens, 1 to 80 chars, same check as course slugs. Unique per course with `(course_id, slug)`, including removed lessons, so an old address never points at a different lesson. |
| `slug_locked_at` (new) | Set when the lesson first becomes public (see SEO). A trigger refuses a slug change once it is set, like `courses_slug_locked` in decision 0020. |
| `description` (new, optional) | Up to 160 chars, used for the search snippet. Empty means the first paragraph is used. |

SQLite can't change a `CHECK`, so this is a table rebuild of `lessons` in one migration. `questions`, progress and points rows point at `lessons`, so the rebuild must keep every foreign key.

**Verify:** the rebuild runs on D1 with `PRAGMA defer_foreign_keys = on`, keeps all rows and keys, and keeps the existing indexes and triggers. Test it on a local copy of staging before it ships. **Replaced:** see "Changed by the spike", item 6.

**Migration of existing documents (Proposed)**

1. A small converter (`documentJsonToMarkdown`, about 100 lines, unit tested) turns the 13 allowed TipTap node and 6 mark types into Markdown. It needs no library: the allowlist in `document.rules.ts` already limits what can be in the JSON.
2. A one-off task reads every document lesson, converts it, runs it through the same save validation, and writes it back in batches. It logs any lesson it can't convert and leaves that one unchanged. **Replaced:** see "Changed by the spike", item 10.
3. Lesson slugs are filled from titles with a small new helper in `shared/` (none exists today; the author types course slugs by hand), with `-2`, `-3` added on a clash inside a course.
4. Staging holds only mock data and a few drafts, and production isn't live, so no rollback copy of the old JSON is kept. **Verify** this is still true on the day it runs.

Old player addresses `/learn/<courseSlug>/<lessonId>` keep working: they redirect to the new address. **Replaced:** see "Changed by the spike", item 18.

## Validation on save and the render path

The server parses, cleans and rewrites the Markdown on every save, and parses it again on every read. The browser never parses lesson Markdown; it only renders the tree the server sends. This keeps the spirit of decision 0017: whatever is saved can't run in a learner's browser.

**On save (Proposed)**

1. Parse with Comark's `createMarkdownParser({ registerDefaultPlugins: false, plugins: [...] })`, listing only the plugins we need (components, task lists, our code and image rules). Comark's built-in `html` plugin is **on by default** and turns `<strong class="x">` into real elements, so turning the defaults off is required, not optional. With it off, HTML stays plain text.
2. Walk the tree with our own allowlist (`document.rules.ts`, rewritten): drop unknown tags with their children, drop unknown attributes, check every URL and image path, check attribute values against their patterns, refuse frontmatter and `:binding` props. **Replaced:** see "Changed by the spike", item 1.
3. Write the cleaned tree back to Markdown with Comark's `renderMarkdown`, and store that. So the database only ever holds Markdown that passed the allowlist, in one canonical form.
4. Refuse a document over 100,000 characters, 24 levels deep or 20,000 nodes (400 `DOCUMENT_TOO_LARGE`), as today.
5. Return what was removed, so the editor can tell the author ("1 unknown component removed: `::chart`"). **Replaced:** see "Changed by the spike", item 1.

Comark's own `security` plugin (allowed tags, blocked protocols) runs too, as a second layer. Our allowlist stays the one that decides. **Replaced:** see "Changed by the spike", item 15.

**On read (Proposed)**

- A GET procedure (decision 0023) parses the stored Markdown, highlights code blocks with Shiki on the server, and returns the Comark tree (`['tag', props, ...children]`) as JSON. **Replaced:** see "Changed by the spike", item 2.
- The public page renders that tree during SSR with `@comark/vue`, mapping each tag to its Nuxt UI prose component. The player and the author's preview render the same tree with the same component (`LessonDocument`).
- Mermaid blocks reach the browser as text; a client-only component loads `mermaid` on first use with `securityLevel: 'strict'`.
- Video embeds show a thumbnail first and load the YouTube or Vimeo iframe on click, so a page with three videos doesn't load three players. **Replaced:** see "Changed by the spike", item 17.

**Caching (Proposed)**

- The parsed, highlighted tree is cached with the Workers Cache API, keyed by lesson id and `version`, so a new save is a new key. This is a cache, not storage: losing it costs only CPU. **Replaced:** see "Changed by the spike", item 2.
- HTML follows today's rules: `public, max-age=60` while ads are off; `private, max-age=60` with a nonce CSP while ads are on (decision 0037). Cloudflare doesn't cache Worker HTML, so the tree cache is what saves CPU.

**Verify:** `renderMarkdown` of a parsed tree gives back equivalent Markdown for every allowed element (a round-trip test over a fixture file), and `@comark/vue` renders a server-made tree during SSR with no hydration mismatch.

## Editor experience

**Replaced (M17, [decision 0051](decisions/0051-visual-lesson-editor.md)):** a visual editor (UEditor, TipTap 3)
fed from Comark's own tree. Since [decision 0053](decisions/0053-one-visual-lesson-editor.md) it is the only editor:
no Markdown text box. The Dec 16 reasoning below still explains why UEditor's own Markdown mode is not used.

**Built (M17 part B):** UEditor with our own node views (callouts, tabs, video, code and Mermaid, image with a required
description, added through a box by upload, paste, drop or link, [decision 0061](decisions/0061-pictures-from-a-file-or-a-link.md); every other component gets the generic view with a props form from the catalog), a slash menu and a
toolbar (one dropdown per group: Text, List, Media, Code, Callout, Layout) from the catalog, a drag handle (drag, turn into, move up and down, duplicate, delete; Alt+Shift+Up and Down move the block with the cursor
from the keyboard), a bubble toolbar (no underline), Markdown
shortcuts (`## `, `- `, a fence, `::tip `) and pasted Markdown (through Comark, as plain text with a notice if it holds
something a lesson can't), task checkboxes. A lesson opens when it reads the same (same Comark tree, not same bytes); a
block the editor can't hold opens locked and is saved exactly as written (decision 0053). "Preview as learner" in the
header shows the unsaved text through the server's check. A save with no change sends nothing; there is no auto-save.
Text typed while a save is on its way is kept and counts as unsaved (the form's fields are locked during a save). A server problem or a save-check refusal shows on
its block, in a polite live region (`role="alert"` is not used while the author is editing).

**M24 ([decision 0064](decisions/0064-editor-blocks-drawn-as-learners-see-them.md)):** code blocks, diagrams and
tables are drawn as learners see them. A bar on hover, selection or cursor (`views/BlockBar.vue`) holds the block's
settings (the catalog form in a popover) and actions, in place of the frame's header and fields; `BlockFrame` keeps the
problems.

- Tables: a grip on each column and row (menu: insert, delete, align, delete table), + on the right and bottom edges,
  and the same actions for the cell with the cursor from the bar or Shift+F10. The commands are TipTap's own with our
  rules (`table-commands.ts`): the first row is always the header; the last body row or column takes the table with it;
  pasted cells take their column's alignment.
- Table look ([decision 0082](decisions/0082-tables-with-a-look.md)): Enter starts a new line in a cell; a line at each
  column's edge resizes it; a right-click (or Shift+F10) opens the cell's menu: insert, move, sort, align, fill, width,
  dropdown, delete. "Table layout" sets the width and the borders. The controls show for the cell you point at or are in.
- Code: the learner's colours while typing (Shiki in the browser, as decorations, `code-colors.ts`), the file name,
  highlighted lines, a language menu and Copy. Lines don't wrap, as on the lesson page.
- A learner opens a diagram in a big dialog with a click on it or its "Open" button (`DiagramViewer.vue`): wheel,
  pinch, buttons and + and - zoom, a drag moves it, "Fit" shows all of it. A long one opens at its top, at a size whose
  text can be read.
- Diagrams: drawn first; "Edit diagram" shows the text beside the drawing (under it in a narrow editor), and the check
  names the wrong line (`check-diagram.ts`) while the last good drawing stays. Starters for a flowchart, a sequence and
  an ERD go in drawn.

**M25 ([decision 0065](decisions/0065-editor-page-like-the-lesson.md)):** the editor looks like the lesson page, with no
box around the writing area, and tools show where you point.

- Toolbar: a pill that sticks to the bottom of the editor's column (Undo, Redo and the Insert dropdowns); the cursor
  stays above it.
- Beside a block: **+** adds a line under it and opens the slash menu; the grip's menu has Turn into (`turn-into.ts`,
  offered only when `turnIntoTargets` has something), Move up, Move down, Duplicate and Delete (`BlockHandle.vue`).
- Every block is drawn as learners see it, with its settings and actions in the block bar; labels are edited in place.
  Tabs and code groups show one child at a time (`tabbed-blocks.ts`, never saved). Locked blocks keep their own look.
- Videos: a YouTube thumbnail, or the play box (Vimeo, or a thumbnail that fails to load). A YouTube or Vimeo link
  pasted on an empty line becomes a video block (`paste-video.ts`). The course outline opens a lesson with a full page
  load, so the page's CSP allows the thumbnail.
- Pictures: a one-line caption (at most 300 characters) edits the image's title, which the lesson page shows under it
  (`LessonImage.vue`).

Decided (owner, Dec 16): a Markdown source editor with a live preview, not UEditor's visual Markdown mode.

**Why (checked in @nuxt/ui 4.13.1):** `UEditor` with `content-type="markdown"` reads and writes Markdown through `@tiptap/markdown`, which uses the `marked` parser, not Comark. It has no idea what `::tip` or `::tabs` are. Each component would need its own TipTap node plus a Markdown tokenizer and writer, and anything it doesn't know is lost on save. A source editor can't lose anything.

**The editor (Decided)**

| Part | Detail |
| --- | --- |
| Write tab | A monospace `UTextarea` (auto-height) holding the Markdown. No new dependency. |
| Preview tab | Sends the text to an author-only procedure (`lesson.previewDocument`), which runs the same save validation and returns the tree and the list of problems (item 1 at the top). Rendered with `LessonDocument`. |
| Insert menu | Buttons that insert a ready snippet at the cursor: Note, Tip, Warning, Tabs, Code group, Steps, Prompt, Collapsible, Video, Diagram, Table. |
| Image button | Uploads as today (decision 0019) and inserts `![alt](/files/lesson-images/...)`. |
| Save | Keeps `expectedVersion` (409 `VERSION_CONFLICT`). A refused save lists every problem (item 1 at the top). |
| Address | Read only, with Copy and Open (M20, decision 0054). Made from ids, so it never changes. A draft course says it goes live at publish; Open is left off there, except for a video or quiz lesson, whose player address the author can read. There is no slug field. |
| Description field | Optional, 160 chars, with a counter. |

**Later, optional:** a Visual tab beside Write and Preview, only if UEditor ever reads Comark components without losing them. Not part of this work. (Done differently in M17: decision 0051.)

### How to add a block

For agents and authors of new components (M17). Every block lives in one catalog, `shared/documents/blocks/`.

1. Add an entry to `markdown-blocks.ts` or `components.ts`: its tags (`elements`), each prop with a Valibot `schema`
   (the server keeps the prop only when it passes) and a `label` if the author sets it, `children`/`parents`/
   `noChildren`/`noText`, and for a component its TipTap `node` name (camelCase). Give it `insert` (group, icon,
   keywords, snippet) to put it in the slash menu and in its group's dropdown in the toolbar. The snippet is an example:
   the lesson format page shows it, and the menus insert it blank (no text, empty fields) unless it is a `starter`
   (inserted as it is, like the flowchart). New icons go in
   the icon list in `nuxt.config.ts`.
2. Add the tag to `SERVER_RULES` in `server/features/courses/markdown.rules.ts` (`{}` when the catalog says it all).
   `document-blocks.test.ts` fails until both sides name the same tags.
3. Draw it on the lesson page (`app/features/documents/utils/prose-components.ts`) and bump the tree format if the render
   tree's shape changes (decision 0046).
4. Add Markdown for it to `test/unit/visual-editor/block-fixtures.ts`. A component needs nothing else in the editor: its
   node, converter mapping, generic view and props form come from the catalog (a view of its own is only for what the
   generic one can't do: `app/features/documents/editor/views/`, registered in `VisualEditor.vue`). A new plain-Markdown element needs a mapping in both converters
   (`app/features/documents/editor/`) and a node in `extensions.ts`.
5. Run `pnpm vitest run test/unit/visual-editor server/features/courses/tests`. If a fixture can't come back byte for
   byte, report it: never make the converter drop or rewrite it.
6. Run `pnpm format:build` and commit the public format files it rewrites (the manifest, example, SKILL.md). The
   block is part of [lesson/v1](#lesson-file-format): only add, never remove or rename. A block added after
   2026-12-18 gets `added: "<date>"`. `test/unit/lesson-format-files.test.ts` fails until the files match.

## Lesson file format

M18, [decision 0052](decisions/0052-public-lesson-format-v1.md). A lesson as one `.md` file, for AI agents and for
Export .md / Import .md in the editor:

```markdown
---
format: lesson/v1
title: "SELECT basics"
description: "Read rows from one table."
minutes: 10
version: 4
---

## Rows
```

- Reader and writer: `shared/documents/lesson-file.ts` (`parseLessonFile`, `writeLessonFile`). Front matter is
  strict (unknown fields refused); a field left out keeps the lesson's value on import; `version` is the import's
  `expectedVersion`. The body is checked by the same allowlist as a save.
- **`slug` is deprecated** ([decision 0054](decisions/0054-addresses-use-row-ids.md), M20). A lesson address is made
  from ids, never from a slug, so the line is still valid in lesson/v1 (v1 only gains things) but is ignored, whatever
  its value, and Export no longer writes it. The import window says so once: "The slug line is ignored: the site makes
  the address." The `/lesson-format` page and the generated files mark the field deprecated.
- **Import window** (`LessonFileTools.vue`): lists what changes (Title, Description, Length, Text; no Slug row) and
  speaks in plain words, no codes or version numbers. A front matter problem is one line with its line number, and an
  unknown field suggests the closest one (`titel` gives "Did you mean title?"). A file written from an older version of
  the lesson is not loaded by default (Save would get 409, so newer changes are never lost); **Replace anyway** loads
  it against the page's own version, so Save still gets 409 if the lesson changed after the page opened. After a 409
  the page says "The lesson changed after you opened this page".
- Public check: `POST /api/lesson-format/v1/check` (anyone, 20 a minute per IP, stores nothing), in
  `server/features/lesson-format/`. Export: `lesson.exportDocument` (author). Import is the editor's, saved by
  `lesson.update`, which refuses a body that still starts with front matter (`FRONT_MATTER_IN_BODY`).
- Published files, made from the catalog by `pnpm format:build` (`scripts/lesson-format-files.ts`):
  `public/lesson-format/v1.json`, `front-matter.schema.json`, `example.md`, `SKILL.md` and `public/llms.txt`.
- Problems have `code`, `element`, `detail` and, for front matter problems, `line`. Each code's fix is in
  `LESSON_PROBLEM_FIXES`.

## Public access, sign-up prompts and SEO

Document lessons move out of the player into their own server-rendered public page. Today the player (`/learn/**`) is a browser-only app with `noindex`, so search engines can't read it.

**Changed Dec 24 ([decision 0083](decisions/0083-one-address-for-every-lesson.md)):** every lesson of a published course lives at `/courses/<course>/<lesson>`, no lesson page has ads, and every redirect between the two addresses is a 302.

**Addresses**

| Address | What it serves | Index | Ads |
| --- | --- | --- | --- |
| `/courses/<course>/<lesson>` of a published course | The lesson, server-rendered as the visitor view: a reading's text, an empty box for a video, a quiz's sign-up prompt | readings only | no |
| `/learn/<course>/<lesson>` | Player for every lesson of a draft or unpublished course | no | no |
| `/learn/<course>/<lesson>` of a published course | 302 to its public address | n/a | n/a |
| `/courses/<course>/<lesson>` of an unpublished course | 302 to its player address | n/a | n/a |

- **Decided (M20, [decision 0054](decisions/0054-addresses-use-row-ids.md)):** every address uses the course's and lesson's ids, never a slug. `/courses/<course id>/<lesson id>` and `/learn/<course id>/<lesson id>`. An address never changes, so a rename needs no redirect. (Earlier plan: a readable course slug plus lesson slug, locked once public; superseded.)
- **Proposed:** only lessons of published courses are public. A learner who started a course that was later unpublished still reads its documents in the player, which renders the same tree.

**Access rule changes (Decided, built as Proposed)**

| Feature | Visitor today | Visitor after |
| --- | --- | --- |
| Document text, images, embeds | Locked | Open |
| PDF download | Locked | Locked (Decided, Dec 16) |
| Mark as complete, progress | No | No |
| Quizzes, exam, points, certificate | No | No |

The public page is the same HTML for everyone (decision 0023). After the page loads, the browser asks for the learner's state of this lesson (done or not, PDF allowed, outline ticks), like `me.summary` in decision 0041. The server still checks the session on every progress, PDF, quiz and exam request.

**Sign-up prompts, reworded (Proposed)**

1. **Outline:** only quizzes show a lock: "Sign up free to take this quiz." Documents have no lock.
2. **When a video ends:** unchanged.
3. **Course page:** unchanged; the button stays "Start learning free".
4. **Progress hint:** "Sign up free to save your progress." Read documents are not remembered in the browser and don't carry over, because a document is only done when "Mark as complete" is pressed.
5. **Leaderboard:** unchanged.
6. **Verify page:** unchanged.
7. **Back to the same place:** after sign-up the learner returns to the lesson and "Mark as complete" is ready. Nothing is marked for them.
8. **Quick sign-up:** unchanged.
9. **New, end of a document lesson (visitors):** where "Mark as complete" would be, a card says "Sign up free to save your progress, take the quiz and earn a certificate." Never in the middle of the text, keeping the rule "no pop-up in the middle of reading".

**SEO (Proposed)**

- **Title:** `<lesson title> · <course title>`. **Description:** the lesson's description field, else the first 155 characters of its text.
- **Canonical link** to `/courses/<course>/<lesson>`. **OG image:** the course cover, as on the course page today.
- **Sitemap:** a small server route `/sitemap.xml` lists home, the catalog, published courses and their document lessons. About 30 lines, so no sitemap module is needed. `robots.txt` points to it.
- **Noindex stays on:** the player, the exam, the verify page, signed-in pages and catalog searches. A whole site stays noindex until `NUXT_SEARCH_INDEXING=true` (owner step at launch).
- **Course page:** each document lesson in its outline becomes a plain link, so search engines find the lessons.

**Verify:** a move onto a lesson from any other page is a full page load; a move between two lessons never is (decision 0083).

## Ads on document lessons

**Undone Dec 24 ([decision 0083](decisions/0083-one-address-for-every-lesson.md)):** no lesson page has ads. What follows is the M16 record.

Document lesson pages become ad pages; everything else about ads stays as decided in 0037 and 0039.

- **Decided:** ads on document lessons; none on the video player, quizzes or the exam.
- **Decided:** one ad box, using the same responsive unit, after the lesson text and before the Previous and Next links. Never inside the text. (Owner, Dec 16.)
- **Proposed:** `isAdPage()` in `shared/utils/ad-pages.ts` adds `/courses/<course>/<lesson>`. These pages then get the nonce CSP and the consent link while ads are on. The ad boundary plugin makes every move to and from the player a full page load.
- **Proposed:** a 302 from a video or quiz lesson's public address goes straight to the player, so no ad script ever loads on a player page.
- **Proposed:** the hash CSP for these pages (ads off) adds `frame-src` for the YouTube no-cookie and Vimeo players and `img-src` for their thumbnail hosts. With ads on, the nonce CSP already allows any `https:` frame.
- **Verify:** the AdSense loader and a Mermaid diagram work together under the nonce CSP (Mermaid writes inline `style`, which `style-src 'unsafe-inline'` already allows).

## Performance on Workers

The risk is Shiki's CPU time and bundle size inside the Worker; the spike measures both before anything is built.

| Item | Plan | Target |
| --- | --- | --- |
| Shiki | `shiki/core` with the JavaScript regex engine (no WASM), 1 light and 1 dark theme, about 12 languages (ts, js, vue, html, css, json, bash, sql, yaml, diff, markdown, text) |  |
| Render CPU, cold tree cache | Parse, clean, highlight and SSR a long lesson (about 3,000 words, 15 code blocks, 2 tabs, 1 diagram) | under 50 ms CPU. **Replaced:** see "Changed by the spike", item 5. |
| Render CPU, warm tree cache | SSR only | under 15 ms CPU. **Replaced:** see "Changed by the spike", item 5. |
| Worker size | Comark, `@comark/vue`, Shiki core with the chosen languages | under 3 MB compressed added (Workers Paid limit is 10 MB) |
| Browser JS | Comark parser and Shiki never ship to the browser; Mermaid loads only on pages with a diagram |  |

The targets are my proposal; the spike reports real numbers. For comparison, the certificate PDF spike used 189 ms CPU.

**Fallback if the targets are missed (Proposed):** highlight code blocks on save and keep the highlighted tree in R2 or the Cache API keyed by lesson version. The database still stores only Markdown. **Replaced:** see "Changed by the spike", item 2.

## Tests

The security tests come first, because the allowlist is the only thing between the author's text and a learner's browser.

| Layer | What it proves |
| --- | --- |
| Unit: allowlist | Raw HTML (`<script>`, `<img onerror>`, `<iframe>`) stays text; `javascript:` and `data:` links are removed; unknown components are dropped with their children; `class`, `style`, `:binding` and frontmatter are removed; another lesson's image is removed; size limits refuse with `DOCUMENT_TOO_LARGE`. Each guard is checked by removing it and seeing the test fail, as in earlier milestones. |
| Unit: round trip | A fixture with every allowed element: parse, clean, write, parse again gives the same tree. |
| Unit: converter | Every allowed TipTap node and mark converts to the expected Markdown. |
| Server (D1) | Migration keeps every lesson, key and trigger; slug lock trigger refuses a change (409 `SLUG_LOCKED`); old player address redirects; visitors get the document but not the PDF or progress. |
| Component | `LessonDocument` renders each component; video embed loads the iframe only on click; Mermaid loads only when a diagram is present. |
| e2e | A visitor opens a document lesson by its address, reads it with no sign-up, sees the end card, signs up and lands back on the same lesson; the page has the right title, canonical link and is in `/sitemap.xml`; the player still has `noindex`; moves between the lesson page and the player are full loads with ads on; the author writes Markdown, previews, saves and sees the result. |

## Existing decisions this changes

Six records in the repo need an update; the milestone that makes each change also updates its record.

| Record | Change | Done in |
| --- | --- | --- |
| Decision 0017 (document lessons are sanitized editor JSON) | Superseded by a new decision: Markdown, Comark, allowlist rebuild on save | M15 |
| spec.md "Visitors and sign-up" (Dec 11): documents locked for visitors | Documents open to visitors; prompts 1, 4, 7 reworded, prompt 9 added | M16 |
| spec.md "Ads" and decision 0037: ads on home, catalog and course pages only | Document lesson pages become ad pages | M16 |
| spec.md "Document lessons": rich text with images | Markdown with the components listed here | M15 |
| Decision 0023 (public pages cached as the visitor view) | Extended to document lesson pages and the lesson tree cache | M16 |
| data-model.md `lessons` | Markdown body, `slug`, `slug_locked_at`, `description`; new decision for the lesson slug lock, like 0020 | M15 |

The Dec 11 rule "no ads in lessons" changes for document lessons only; the player, quizzes and exam keep it.

## What the spike must prove

The spike is one throwaway session that answers these questions with numbers before M15 starts. It changes no product code on main.

- [ ] **Raw HTML:** with `registerDefaultPlugins: false`, HTML stays text in Comark 0.10.1. With defaults on, show what gets through (confirms why defaults must be off).
- [ ] **Allowlist shape:** a 50-line prototype of the tree walk handles components, attributes, URLs and `:binding` props.
- [ ] **Round trip:** `renderMarkdown(parse(x))` keeps every allowed element in a fixture file.
- [ ] **Worker CPU and size:** the long-lesson numbers in the Performance table, measured on `wrangler dev`, plus the added Worker size. Staging deploys only from main, so the staging CPU check happens after M15 merges, in the Cloudflare dashboard.
- [ ] **SSR:** `@comark/vue` renders a server-made tree with Nuxt UI prose components, no hydration warnings, and `nuxt typecheck` passes.
- [ ] **Editor preview:** `lesson.previewDocument` answers for a long lesson in under 300 ms on wrangler dev. No UEditor work: the owner chose the source editor.
- [ ] **Migration:** converter output for every staging document lesson, and the `lessons` table rebuild run on a local copy of staging D1 with all keys and triggers intact.
- [ ] **Mermaid:** `mermaid` 12.4 renders under our hash CSP with `securityLevel: 'strict'`, loaded on demand; size of the chunk.

Output: `docs/spikes/markdown-documents.md` with each answer, numbers and a go or no-go, in a PR that also adds this spec as docs/markdown-lessons.md and the M15 and M16 sections of docs/plan.md. The PR holds docs only, so it can be merged; prototype code stays out of it.

## Session plan

Five Claude Code sessions: a docs-only spike, then two milestones of two parts each, following `docs/milestone-sessions.md`. Each part B runs on part A's branch and PR, and you merge only after part B.

| # | Session | Model | Branch | Builds |
| --- | --- | --- | --- | --- |
| 1 | Spike | Opus | `spike-markdown-documents` | Answers, numbers, this spec and the plan in `docs/` |
| 2 | M15 part A | Opus | `m15-markdown-documents` | Migration, converter, allowlist, render tree, procedures |
| 3 | M15 part B | Sonnet | same | Markdown editor, preview, `LessonDocument`, player rendering |
| 4 | M16 part A | Opus | `m16-public-lessons` | Access rules, addresses, redirects, sitemap, robots, ad pages, CSP |
| 5 | M16 part B | Sonnet | same | Public lesson page, prompts, SEO tags, ad box, e2e |

M15 keeps documents locked for visitors, so after M15 the app works as today with a new format. M16 opens them. If the spike says no-go, M15 and M16 are rewritten before any build. The spike card carries this spec's text after its prompt, because sessions can't read this Doc.

**Session 1: Spike (Opus)**

```markdown
Run a spike for Markdown document lessons. The spec is attached below this prompt.

1. Read AGENTS.md, docs/current-state.md, decision 0017, server/features/courses/document.rules.ts and the spec.
2. Answer every item in the spec's "What the spike must prove" list. Use comark 0.10.1, @comark/vue 0.10.1, @comark/plugin-shiki 0.10.1, shiki 4.6.1 and mermaid 12.4.1 at exact versions. Measure on wrangler dev.
3. Write docs/spikes/markdown-documents.md: each item, what you ran, the numbers, and a go or no-go. Keep prototype code out of the pull request.
4. Save the attached spec as docs/markdown-lessons.md. Add M15 "Markdown document lessons" and M16 "Public document lessons" to docs/plan.md with "Done when" checks taken from the spec. Record the spec's four owner decisions (Dec 16) in docs/open-questions.md as answered, including the "one ad box per page" item.
5. Work on branch spike-markdown-documents. Open a draft pull request with docs changes only. Never merge, never push to main.
6. If a finding changes the spec, say so at the top of the findings file. Don't guess a product rule; ask me.
```

**Session 2: M15 part A, server (Opus)**

```markdown
Build part A (server) of milestone M15 from docs/plan.md: "Markdown document lessons".

1. Read the Next section of docs/current-state.md, the M15 section of docs/plan.md, docs/markdown-lessons.md and docs/spikes/markdown-documents.md. AGENTS.md is already loaded.
2. Show me a short step list before writing code.
3. Build the server side only: the lessons table rebuild (Markdown body, slug, slug_locked_at, description, slug lock trigger), the JSON to Markdown converter and migration task, the allowlist rewrite of document.rules.ts with Comark (default plugins off), the render tree procedure with Shiki and the tree cache, lesson.previewDocument, and their tests. Documents stay locked for visitors in M15. No pages or Vue components.
4. Write the decision that supersedes 0017 and the lesson slug lock decision. Update docs/data-model.md.
5. Work on branch m15-markdown-documents. Open a draft pull request. Never merge, never push to main.
6. If the spec or data model doesn't answer something, add it to docs/open-questions.md and ask me. Don't guess a product rule.
7. Finish with pnpm check passing and CI green. End the pull request description with a "Handoff to part B" section of 40 lines or fewer. Don't update docs/current-state.md yet.
```

**Session 3: M15 part B, UI (Sonnet)**

```markdown
Build part B (UI) of milestone M15 from docs/plan.md, on branch m15-markdown-documents and its draft pull request #<PR>.

1. Read the "Handoff to part B" section of pull request #<PR>, app/AGENTS.md and the editor and render sections of docs/markdown-lessons.md. Read server code only where the handoff and shared/contracts/ don't answer a question.
2. Build LessonDocument (Comark tree to Nuxt UI prose components, LessonVideoEmbed with click to load, Mermaid loaded only when needed). Use it in the player and the author preview. Replace DocumentEditor with the Write, Preview and Insert editor plus the slug and description fields.
3. Add component tests and the M15 e2e "Done when" checks.
4. Never merge, never push to main. Product questions go to docs/open-questions.md, then ask me.
5. Finish with pnpm check and the full pnpm test:e2e passing, CI green, docs/current-state.md updated in place, and the pull request's Before and After filled in.
```

**Session 4: M16 part A, server (Opus)**

```markdown
Build part A (server) of milestone M16 from docs/plan.md: "Public document lessons".

1. Read the Next section of docs/current-state.md, the M16 section of docs/plan.md and the access, SEO and ads sections of docs/markdown-lessons.md. AGENTS.md is already loaded.
2. Show me a short step list before writing code.
3. Build the server side only: the public GET procedure for a document lesson by course slug and lesson slug (visitor view), the learner state read for the browser, access rule changes (documents open; PDF and progress still need an account), the slug lock on publish, redirects for old player addresses and for video and quiz lessons, /sitemap.xml and robots.txt, isAdPage and the CSP for lesson pages, and their tests.
4. Update decisions 0023 and 0037 and the spec's visitor and ads sections.
5. Work on branch m16-public-lessons. Open a draft pull request. Never merge, never push to main.
6. If the spec doesn't answer something, add it to docs/open-questions.md and ask me. Don't guess a product rule.
7. Finish with pnpm check passing and CI green. End the pull request description with a "Handoff to part B" section of 40 lines or fewer. Don't update docs/current-state.md yet.
```

**Session 5: M16 part B, UI (Sonnet)**

```markdown
Build part B (UI) of milestone M16 from docs/plan.md, on branch m16-public-lessons and its draft pull request #<PR>.

1. Read the "Handoff to part B" section of pull request #<PR>, app/AGENTS.md and the access, prompts, SEO and ads sections of docs/markdown-lessons.md. Read server code only where the handoff and shared/contracts/ don't answer a question.
2. Build the page /courses/[slug]/[lessonSlug]: server-rendered visitor view, learner state after load, Mark as complete, the end-of-lesson sign-up card, Previous and Next, and one ad box after the text. Add SEO tags, plain links to document lessons in the course outline, and the reworded sign-up prompts.
3. Add component tests and the M16 e2e "Done when" checks.
4. Never merge, never push to main. Product questions go to docs/open-questions.md, then ask me.
5. Finish with pnpm check and the full pnpm test:e2e passing, CI green, docs/current-state.md updated in place, and the pull request's Before and After filled in.
```

## Owner decisions (Dec 16)

The owner took all four recommendations on Dec 16, 2026, so no product question is open before the spike.

1. **Editor:** a Markdown source editor with Write, Preview and Insert. No visual editor.
2. **PDF download:** signed-in learners only.
3. **Prompt blocks:** Copy button only. No "Open in Cursor", "Open in Windsurf" or "Open in Claude" buttons.
4. **Ad placement:** one ad box after the lesson text. This also answers the "one ad box per page" item in `docs/open-questions.md`.

## Sources

Checked on Dec 16, 2026 from the npm registry and the published packages:

- [comark 0.10.1](https://registry.npmjs.org/comark) (Dec 11, 2026): built on markdown-exit; default plugins include `html` and `security`; `registerDefaultPlugins: false` keeps HTML as text; `renderMarkdown` writes a tree back to Markdown.
- [@comark/vue 0.10.1](https://registry.npmjs.org/@comark/vue) and [@comark/plugin-shiki 0.10.1](https://registry.npmjs.org/@comark/plugin-shiki) (needs shiki ^4.6.1). Unscoped `comark-*` packages (tabs, steps, diagrams) are not from the Comark team and are not used.
- [@nuxt/ui 4.13.1](https://registry.npmjs.org/@nuxt/ui): `UEditor` Markdown mode uses `@tiptap/markdown` (marked); prose components include Note, Tip, Warning, Caution, Tabs, CodeGroup, Steps, Prompt and Collapsible.
- [shiki 4.6.1](https://registry.npmjs.org/shiki) (Dec 7, 2026) and [mermaid 12.4.1](https://registry.npmjs.org/mermaid) (Dec 1, 2026).
- [@nuxtjs/mdc README](https://unpkg.com/@nuxtjs/mdc@0.23.1/README.md), which names Comark as its successor (read earlier in this channel).
- Repo [kimsourly1912/e-learning](https://github.com/kimsourly1912/e-learning) at 215bcaa: decisions 0017, 0020, 0023, 0031, 0037, 0039; spec.md; nuxt.config.ts; the lesson schema and player.
