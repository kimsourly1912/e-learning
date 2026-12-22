# 0074. Public docs live in content/docs, built once, served as a page and as Markdown

Accepted on 2026-12-22. The owner approved the public API plan, part 3 of which is these pages. Moves the API key guide
of [0058](0058-api-keys-for-course-import.md) off `/course-format`. Uses the lesson render of
[0046](0046-markdown-document-lessons.md).

## Context

- The API key guide was a long Vue component on `/course-format`. A person could read it; an AI got HTML around it.
- Its limits were typed by hand, so they could drift from the code.
- A person and an AI must read the same facts.

## Decision

- **One source per page:** `content/docs/<id>.md`, front matter (title, description) and plain Markdown. No tabs, code
  groups or collapsible blocks: without JavaScript they hide text.
- **Built once:** `scripts/docs-pages.ts` (`pnpm format:build`) puts the limits, scopes and key days from the constants
  and `wrangler.jsonc` in as `{{name}}`, checks the text with the lesson allowlist, builds the render tree, and writes
  `shared/docs-pages/generated/`. A test fails while a committed file is stale. No request parses or highlights (the
  first highlight costs hundreds of ms of CPU).
- **Page and Markdown:** `/docs`, `/docs/automation`, `/docs/api` and `/docs/ai-agents` draw the tree with
  `LessonDocument`, server-rendered. The same address with `.md` answers the source text with the facts filled in.
  `llms.txt` names them.
- **The site's address** is `https://site.invalid` in the source and the generated files, replaced from
  `NUXT_PUBLIC_SITE_URL` when served, never from the request. Site links are full addresses, because the lesson link
  rule drops site paths and is not widened.
- **Languages lessons don't have** (`python`, `powershell`) are drawn as plain text; the Markdown keeps their names.
- **A code block with a colour under 4.5:1** on the light theme is drawn without colours. Lessons are unchanged.
- **The commands and scripts are tested:** `test/e2e/docs.spec.ts` takes them from the served Markdown and runs them.

## Alternatives

- **Nuxt Content:** a second Markdown parser and renderer, and its database on Workers, for a few pages.
- **A docs service:** another host, deploy and look; facts copied by hand.
- **OpenAPI:** describes the calls well but not the steps, the key safety or the scripts. It can be added later.

## Consequences

- Change a fact in code, run `pnpm format:build`, commit. Change words in `content/docs/`.
- A new docs page needs an entry in `shared/docs-pages/pages.ts`, a route, a component and a Markdown route.
- `/course-format` keeps a short section under `#use-an-api-key` with links to both pages.
