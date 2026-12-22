# 0046: Document lessons are Markdown, refused (not stripped) by an allowlist, highlighted on save

Status: accepted (2026-12-16, M15). Supersedes [0017](0017-document-lessons-sanitized-editor-json.md). Spec:
[markdown-lessons.md](../markdown-lessons.md) and its spike ([spikes/markdown-documents.md](../spikes/markdown-documents.md)).

## Context

Documents become public, docs-style pages (M16): code blocks with highlighting, callouts, tabs, steps and video
embeds, written by the author as text. The TipTap JSON of 0017 can't express these, and the owner wants a save to
fail loudly rather than lose parts silently (Dec 16).

## Decision

- `lessons.document_body` holds canonical Markdown, at most 100,000 characters (`CHECK`). No JSON check.
- Every save (`lesson.update`) parses it with Comark (default plugins off, so HTML stays text; components block-only)
  and walks the tree with our allowlist (`markdown.rules.ts`). Anything not allowed refuses the save:
  400 `DOCUMENT_INVALID` with `data.problems` (`{code, element, detail?}`, each once). The one automatic change is
  `#` to `##`. What is stored is `renderMarkdown` of the checked tree, so the database holds one canonical form.
- Code is highlighted on save with Shiki (precompiled grammars, JavaScript engine) into a render tree stored in R2 at
  `lesson-documents/<lessonId>/<version>.f1.json`, written after the commit (best effort). The player reads it, and
  rebuilds and stores it when it is missing or of an older format. Every write that bumps a document lesson's
  version queues the old tree's delete in the outbox.
- `lesson.previewDocument` (author) returns the tree and the problems for unsaved Markdown, saving nothing.
- Image keys are read from the stored Markdown with a strict pattern; the files rules of M4 stay (own lesson's uploads,
  IMAGE_MISSING on a save that adds a deleted one).
- Migration 0013 rebuilds the 6-table chain by hand (D1 can't rebuild `lessons` alone); the converted Markdown and
  slugs are literal values written by `pnpm db:m15-values`, guarded by a `batch_guard` row.

## Alternatives

- Keep TipTap JSON and add nodes: every new block needs an editor extension, a sanitizer rule and a renderer.
- Strip what isn't allowed (0017's way): the author loses text without knowing.
- Highlight on read with a cache: the first read in a new isolate costs 270 to 500 ms of CPU (spike).

## Consequences

- The player gets a tree (`{format, nodes}`), never Markdown or HTML; the browser renders it without parsing.
- A lost R2 tree only costs one rebuild. A tree orphaned by a reader's rebuild racing a save is not swept yet.
- Theme colours under 4.5:1 are replaced by value in `main.css`, not in the server's theme: both colours are written
  into each saved tree, so only CSS also fixes lessons saved before, with no rebuild (Dec 22).
- A rule made stricter later shows as a problem on the next save of an old lesson, not on read.
