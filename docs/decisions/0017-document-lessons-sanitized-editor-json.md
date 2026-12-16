# 0017: Document lessons are editor JSON, rebuilt from an allowlist on save

Status: superseded by [0046](0046-markdown-document-lessons.md) (2026-12-16, M15). Accepted 2026-12-11, M4.

## Context

Document lessons are text with images, written in the site ([spec.md](../spec.md#document-lessons)). The data model
stores them as editor JSON in `lessons.document_body`, "rendered and sanitized on the server". The author writes
them; learners read them from M8 under a strict CSP. Whatever is saved must never be able to run in a learner's
browser, even if the author's account or browser were compromised.

## Decision

- **Editor:** Nuxt UI's `UEditor` (TipTap 3, already a dependency of `@nuxt/ui`), saving TipTap / ProseMirror JSON.
  The toolbar offers only what the server keeps.
- **Sanitizer:** `sanitizeDocument` (`server/features/courses/document.rules.ts`) rebuilds the document from an
  allowlist before every save: nodes `paragraph`, `heading` (levels 1 to 4), `bulletList`, `orderedList`,
  `listItem`, `blockquote`, `codeBlock`, `horizontalRule`, `hardBreak`, `image`, `text`; marks `bold`, `italic`,
  `underline`, `strike`, `code`, `link`. Unknown nodes are dropped with everything inside them; unknown marks and
  attributes are dropped; each node may hold only the kind of children it allows. Links keep only absolute
  `http`, `https` and `mailto` addresses. Images keep only files uploaded for the same lesson
  (`/files/lesson-images/<lessonId>/<uuid>.<png|jpg|webp>`). Documents over 500,000 characters of JSON, 24 levels
  deep or 20,000 nodes are refused (400 `DOCUMENT_TOO_LARGE`).
- **Rendering (M8):** the learner page renders the stored JSON with text escaping only; no HTML is ever stored.

## Alternatives

- **Store HTML and sanitize it (DOMPurify or similar):** needs a DOM in the Worker and trusts a large parser; JSON
  with an allowlist has nothing to parse.
- **Markdown:** simpler to store, but the author asked for text with images written in the site, and Markdown
  allows raw HTML unless that is also filtered.
- **Validate and refuse instead of rebuilding:** a paste from another site would often be refused for one unknown
  attribute; rebuilding keeps the text and drops only what isn't allowed.

## Consequences

- A new formatting feature needs both a toolbar item and an allowlist entry (and a test).
- Images uploaded but left out of the saved document stay unused in R2 until a cleanup job exists
  ([current-state.md](../current-state.md)).
