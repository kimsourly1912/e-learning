# Spike: Markdown document lessons

Date: 2026-12-16. Versions: comark 0.10.1, @comark/vue 0.10.1, @comark/plugin-shiki 0.10.1, shiki 4.6.1,
mermaid 12.4.1 (plus @shikijs/langs-precompiled 4.6.1, see item 4). Nuxt 4.7.1, Nuxt UI 4.13.1, wrangler 4.172.1.
The prototype code is not in this repository; this file keeps what it proved.

## Findings that change the spec

Read these first. Each one changes something the spec proposes. None of them is a product rule I decided:
the owner answered the product questions on Dec 16 ([Owner's answers](#owners-answers-dec-16)).

1. **Highlighting can't run when a page renders.** The first highlight in a new Worker isolate costs 270 to 680 ms
   CPU for the long lesson, far over the 50 ms cold target. The spec's fallback becomes the plan: highlight on save
   (and in preview), keep the highlighted tree in R2 or the Cache API keyed by lesson id and version, and keep only
   Markdown in D1. The page render never loads the parser or Shiki.
2. **Use Shiki's precompiled grammars, not Comark's Shiki plugin.** The plugin converts every grammar's regexes at
   run time (2.5x slower cold). We call `shiki/core` with `@shikijs/langs-precompiled` and the raw JavaScript
   engine ourselves (about 30 lines). This adds one dependency the spec doesn't list.
3. **`ProsePre` is too heavy for the 15 ms warm target.** On the long lesson, the 16 `ProsePre` blocks cost about
   12 ms of SSR. With every Nuxt UI prose component, warm SSR is 40 ms (the empty page alone is 8 ms). With our own
   light code block, the rest fits: 15 ms for the whole page. Decided (Dec 16): our own light code block (filename,
   copy button, the same look), Nuxt UI for the other components.
4. **The lessons table can't be rebuilt alone on D1.** `DROP TABLE lessons` deletes its rows first, and the
   foreign keys act on that: `RESTRICT` (lesson_progress, quiz_attempts) fails at once, even with
   `defer_foreign_keys`, and `CASCADE` would delete every question. D1 ignores `PRAGMA foreign_keys = OFF`. The
   migration must rebuild the whole chain of 6 tables (lessons, questions, exam_try_questions, course_progress,
   lesson_progress, quiz_attempts) in one migration. Tested on a copy of staging: every row kept (item 7). A
   migration that Drizzle generates would fail the same way: write this one by hand.
5. **Components must be block-only.** Comark's component plugin also turns `[text]` into a span and `:name` into an
   inline component, so ordinary prose like `see [1]`, `arr[0]` or `:smile:` loses its brackets or text. We
   register the plugin's block rules only (`::note`, `:::tabs-item`) and turn its inline rules off.
6. **`video-embed` has an `id` prop.** The spec says `id` is never allowed. It stays a prop of our own
   `LessonVideoEmbed`, checked against the provider's pattern, and is never an HTML `id`. The spec should say so.

## How it was measured

- **Worker CPU:** the staging build (`CLOUDFLARE_ENV=staging pnpm build`) under `wrangler dev` (local workerd), with
  the V8 CPU profiler attached through wrangler's inspector. One profile per request; CPU is the sum of non-idle
  samples (50 µs interval). "Cold" means a new wrangler process (new isolate). "Nuxt warm" means the empty page was
  requested once first, so the number is the Markdown stack's own first-use cost. Medians are of 9 runs after 2
  warm-up hits. The container's CPU is not Cloudflare's, so these numbers compare options; they are not production
  numbers. The staging CPU check runs after M15 merges.
- **Worker size:** `wrangler deploy --dry-run` on the built Worker, before and after.
- **Long lesson:** generated: 3,525 words, 15 code blocks in 8 languages (with filenames and line highlights), 2
  `::tabs` (4 code blocks), 1 Mermaid diagram, notes, steps, a table, lists. 29.9 KB of Markdown; the highlighted
  tree is 104.5 KB of JSON.
- **Browser:** Chromium (Playwright) against the same `wrangler dev`, with the site's real CSP.

## What the spike had to prove

### 1. Raw HTML: GO

With `registerDefaultPlugins: false`, every HTML form stays text: `<script>`, `<img onerror>`, `<iframe>`,
`<style>`, `<svg onload>`, comments and `<javascript:…>` autolinks are paragraphs of plain text. `{.class}`
attributes and YAML frontmatter stay text too (`---` becomes a divider).

With the defaults on, this gets through as elements: `<script>`, `<iframe src>`, `<style>`, `<svg>`, `class` and
`style` on any element (`{.evil style=…}`), `:binding` props, frontmatter; only `on*` attributes are removed (by the
`security` plugin). Links with `javascript:`, `vbscript:`, `file:` or `data:` stay text in both modes (the
Markdown parser refuses them), but `//evil.com` and `/admin` are kept as links, so the allowlist must check them.

Parser used: `createMarkdownParser({ registerDefaultPlugins: false, autoClose: false, plugins: [blockComponents(),
taskList()] })`, where `blockComponents` is `markdownItComponents` with the rules `comark_inline_component` and
`comark_inline_span` turned off (finding 5). `autoClose` is off: a save must not silently close an open `**`.

### 2. Allowlist shape: GO

A 65-line prototype rebuilds the tree (`[tag, props, ...children]`) from a table of tag rules: unknown props are
never copied, each rule returns the props it keeps or "drop". It handles:

- Components and their only props: `tabs` keeps only `tabs-item` children (label 1 to 40 characters),
  `code-group` only code blocks, `steps` level 2 to 4, `prompt` description up to 120, `collapsible` name up to
  40, `video-embed` provider + id pattern + title up to 120 (dropped when wrong).
- Links: `https`, `http`, `mailto` and paths starting `/courses/` (not `..`); `//host`, `/\host`, `/admin` dropped.
- Images: only this lesson's `/files/lesson-images/<lessonId>/<uuid>.(png|jpg|webp)`, alt required.
- Code blocks: the code text only; language from the fixed list, else `text`; filename up to 100; line numbers.
- `#` becomes `##`, `#####` and `######` become `####`. Depth over 24 or over 20,000 nodes throws.
- Every `class`, `style`, `id`, `ui`, `on*`, `:binding`, `{.class}`, `{#id}` and YAML props block on a component is
  dropped (tested). Two shapes are rebuilt by the server, never copied: the task-list checkbox (the plugin itself
  writes `:checked` and `:disabled` bindings; we write `checked`/`disabled` booleans) and table alignment (only the
  exact values `text-align:left|center|right`).

Found while testing: the renderer (`MarkdownDocument`) also resolves `Prose<Tag>` and `<Tag>` from globally
registered components, evaluates `:binding` props against render data, and turns `template` children into slots.
The allowlist must run before render; the renderer gets an explicit component map, and the prose components are
made non-global (item 5).

### 3. Round trip: GO

`renderMarkdown(clean(parse(x)))`, parsed and cleaned again, gives the same tree, and a second render gives the
same Markdown, for the fixture with every allowed element (35 element kinds: all headings, marks, links, image,
nested and numbered lists starting at 3, task list, quote, divider, aligned table, code with filename and
highlights, unknown language, mermaid, all 11 components) and for the long lesson.

Two things change on the first save, by design: `\[1\]`-style escapes are added where text could read as syntax,
and the cleaner's changes (`#` to `##`, unknown language to `text`) become part of the stored Markdown.

### 4. Worker CPU and size: size GO; CPU GO only with the fallback

**Added Worker size: +381 KiB gzip** (+1,970 KiB raw), for parser, allowlist, serializer, Shiki core, 11
precompiled grammars, 2 themes, the renderer and the prose components. Before: 6,432 KiB raw / 1,722 KiB gzip;
after: 8,402 / 2,103. Target was under 3 MB.

**In the browser:** the entry chunk is unchanged (+108 bytes). A document page loads one more chunk, the renderer
and prose components: 42.7 KB raw / 13.1 KB gzip. Neither the parser nor Shiki is in any browser chunk (checked by
content). Mermaid: item 8.

**Shiki cold cost per language** (Node 24, first tokenization after loading the grammar, ms CPU):

| Grammar | Regex engine (Comark plugin) | Precompiled + raw engine |
| --- | --- | --- |
| typescript | 211 | 68 |
| vue | 282 | 63 |
| css | 181 | 42 |
| html | 152 | 56 |
| sql | 127 | 24 |
| shellscript | 93 | 31 |
| markdown | 79 | 26 |
| javascript, yaml, diff, json | 189, 34, 22, 18 | 49, 12, 9, 9 |

**Long lesson on wrangler dev** (ms CPU):

| Request | Fresh isolate, Nuxt warm | Warm |
| --- | --- | --- |
| Empty page (baseline) | 86 to 109 (first request of any page) | 8.3 |
| Parse + clean, no highlight (API only) | 82 | – |
| Parse + clean + highlight, precompiled (API only) | 267 | 18 to 23 |
| Same with Comark's Shiki plugin | 676 | – |
| Full page: parse + clean + highlight (precompiled) + SSR | 355 (479 to 492 in a brand new process) | 74 to 121 |
| Full page, Comark's Shiki plugin | 728 | – |
| SSR only, tree cached in memory, every Nuxt UI prose component | – | 40.2 (36.6 to 43.9) |
| Same, plain tags as native elements (rich components only) | – | 32.6 |
| Same, without `ProsePre` | – | 20.8 |
| Same, without `ProsePre` and tabs | – | 17.1 |
| Same, without `ProsePre`, tabs, steps, notes | – | 15.1 |
| SSR from a stored tree (JSON from R2 or cache, no parser or Shiki loaded) | 110 (all prose) / 58 (no `ProsePre`) | 59 / 28 |
| Same, brand new process | 168 | – |

Reading: the 50 ms cold target can't be met with any highlighting at render time, and even parsing alone costs
82 ms on first use (module start-up). With the fallback, a page render loads neither, and its first render in a new
isolate is 58 ms with a light code block (finding 3). The warm "SSR only" target of 15 ms is met only without
`ProsePre`; the 8 ms empty page is part of every number. For comparison, the certificate PDF used 189 ms deployed.

Targets the owner accepted on Dec 16 (to check on staging after M15): warm render of the long lesson under 30 ms;
first render in a new isolate under 150 ms; save and preview (parse, clean, highlight) under 300 ms wall.

Page weight: the long lesson's HTML is 261 KB (45 KB gzip), of which 75 KB is the Nuxt payload (the tree,
sent once more for hydration). Acceptable; a later option is to render the document as a server component.

### 5. SSR: GO

`MarkdownDocument` from @comark/vue renders the server-made tree with Nuxt UI prose components. In Chromium, the
long-lesson page and the fixture page hydrate with **no console messages at all** (no hydration mismatch, no CSP
violation), tabs switch after hydration, and `nuxt typecheck` passes with the prototype pages and server code in
place.

Each component renders with the proposed props and needs only `ui: { prose: true }`, not `@nuxt/content`
(checked in the browser): `ProseNote`, `ProseTip`, `ProseWarning`, `ProseCaution` (four distinct styles),
`ProseTabs`/`ProseTabsItem` (labels shown, switching works), `ProseCodeGroup`, `ProseSteps` (`level` "2" to "4"),
`ProsePrompt` (only a "Copy prompt" button: its `actions` default is empty and copy is always added), `ProseCollapsible`
(`name` shown), `ProsePre` (filename header, copy button). Task-list checkboxes render disabled. Not verified: that
line highlights are marked; the prototype highlighter didn't add the line class, so M15 must.

Three things M15 must do:

- `ui.prose: true` registers every prose component **globally** (about 60, including `ProseScript` and
  `ProseCallout` with a link prop). Make that folder non-global with a `components:dirs` hook in a local module
  after `@nuxt/ui`, and import the ones we use by path (`@nuxt/ui/components/prose/...`). Tested; the renderer then
  can't reach any other component.
- `ProsePre` shows file-type icons from the `vscode-icons` set for filenames. They aren't bundled, so `@nuxt/icon`
  tries `api.iconify.design`, which our CSP blocks (seen in the browser as a `connect-src` violation). Bundle the
  few icons used or turn the filename icons off (moot if we use our own code block).
- Mermaid fences are passed to a client-only component with a `transformNode` on the renderer; nothing else
  changes the tree at render time.

### 6. Editor preview: GO

A POST with the long lesson's Markdown that parses, cleans, re-serializes, parses again and highlights (what
`lesson.previewDocument` will do) answers in **15 to 19 ms warm** and **236 to 254 ms** as the first request of a
brand new process (curl wall time, no profiler, 2 runs of each). Under the 300 ms target, with little margin on a
cold isolate; the oRPC policy and body checks add little.

### 7. Migration: converter GO; single-table rebuild NO-GO, chain rebuild GO

**Converter (TipTap JSON to Markdown):** TipTap nodes become a Comark tree, then Comark's own serializer writes
the Markdown, so escaping lives in one place. Staging has 10 document lessons (headings, paragraphs, code blocks,
bullet lists; one is empty). All 10 convert and keep every character of text after parse and clean. A synthetic
document with every node and mark of decision 0017 (level 1 heading, all marks, a bold link, hard break, text full
of Markdown syntax such as `*`, `#`, `<b>`, `::note`, `1.`, `|`, a list starting at 3 with a nested list, a quote, a
divider, a code block containing a ``` fence, a `javascript` code block, images) also keeps all its text. Fixed on
the way: spaces at the edge of a mark (`" italic"`) must move outside the `*`, or they are lost.

Not converted: `underline` (no Markdown form; the text stays) and images without alt text (the cleaner drops them).
Staging has neither; see the questions.

**Table rebuild, on a local copy of staging D1:** staging is at migration 0012. The copy has staging's exact key
structure with short ids (6 courses, 10 sections, 28 lessons, 106 questions, 208 lesson progress, 67 quiz attempts,
34 course progress, 310 exam try questions, all 10 real document bodies); names, emails and question text are
replaced. Run with `wrangler d1 execute --local` (workerd's SQLite):

| Variant | Result |
| --- | --- |
| New table, copy, `DROP TABLE lessons`, rename, with `PRAGMA defer_foreign_keys = on` | Fails: `FOREIGN KEY constraint failed` (RESTRICT is immediate). Rolled back, no data lost |
| Same with `PRAGMA foreign_keys = OFF` | Fails the same way (D1 ignores it; Cloudflare's docs confirm) |
| `PRAGMA legacy_alter_table = on`, rename old away, create new, drop old | Fails: Drizzle's CHECKs name the table (`"lessons"."type"`), which the legacy rename leaves broken |
| Rebuild the chain of 6 tables: create all `__new` tables (with temporary unique indexes for the composite keys), copy parents first, drop children first, rename, recreate the 10 indexes | **Works.** 43 statements, one transaction |

After the chain rebuild: the row checksum of every chain table (and exam_tries, sections) is identical to before;
the 7 foreign keys point at `lessons`; `foreign_key_check` finds nothing; 69 indexes as before; the 3 triggers are
kept; 30 CHECKs as before; `integrity_check` ok; no `__new` or `__tmp` name left. Behaviour after: deleting a lesson
with progress fails (RESTRICT), deleting a quiz lesson removes its questions (CASCADE) and clears
`last_lesson_id` (SET NULL), and a document lesson without Markdown fails its CHECK. The 10 lessons hold Markdown in
`document_markdown` in the prototype; M15 keeps the name `document_body`.

The converter is JavaScript, so the Markdown goes into the migration as literal values (`WITH md(id, markdown) AS
(VALUES …)`), generated from each environment's documents just before its deploy. Production has no lessons yet.
A lower-risk alternative is no rebuild at all: keep `document_body` and its `json_valid` check and store
`{"markdown": "..."}`. It works but leaves a misleading column; I recommend the chain rebuild.

### 8. Mermaid: GO

mermaid 12.4.1 is imported in `onMounted` only, initialised with `securityLevel: 'strict'` and `startOnLoad:
false`. The sequence diagram draws an SVG under the site's hash CSP with no violation and no console message
(`style-src` already allows inline styles). It loads only on a page with a diagram: **20 chunks, 960 KB raw / 254 KB
gzip** for a sequence diagram (other diagram types load other chunks; not measured). Mermaid is not in the Worker
bundle.

## Owner's answers (Dec 16)

The four questions this spike raised, answered by the owner on Dec 16, 2026:

1. **A save with anything not on the allowlist is refused**, and the response lists every problem. Nothing is
   silently stripped. So in M15 the allowlist walk reports problems instead of dropping parts (the prototype in
   item 2 dropped them). This covers unknown components, props, links, images without alt text and wrong video ids.
2. **Migration drops underline and keeps the text.**
3. **Code blocks use our own light code-block component**, not Nuxt UI's `ProsePre` (finding 3).
4. **Targets accepted:** warm render of the long lesson under 30 ms CPU, first render in a new isolate (cold)
   under 150 ms, preview under 300 ms. Checked on staging after M15 merges.
