# 0052. A public lesson file format (lesson/v1) with an open check endpoint

Accepted on 2026-12-18 (owner's six picks in the M18 plan). Builds on [0046](0046-markdown-document-lessons.md) and
[0051](0051-visual-lesson-editor.md).

## Context

Authors want AI agents (Claude Code, Codex) to write lessons. An agent can write Markdown, but it can't know our
allowlist, and it must not hold the author's session cookie. Writes refuse any request without the site's Origin
(CSRF guard), and there are no API tokens.

## Decision

- **One file per lesson.** `format: lesson/v1` front matter, then the body in the same Comark Markdown every save
  stores. `shared/documents/lesson-file.ts` is the one reader (`parseLessonFile`) and writer (`writeLessonFile`); the
  editor's Import .md, Export .md and the check use it. Only Markdown is stored, as before: the front matter is split
  off before the body is checked, and its fields map to the lesson's own columns.
- **Strict front matter.** Flat `key: value` lines: `format`, `title` required; `slug`, `description`, `minutes`,
  `version` optional. An unknown field, nesting, a list, an anchor, an alias, a tag or a key written twice is refused
  with a stable code. A field left out keeps the lesson's value on import. Front matter over 30 lines or 4,000
  characters is refused before the YAML is read (FRONT_MATTER_INVALID): the reader's duplicate-key check grows with
  the square of the key count, and 20,000 keys cost about 8 s of CPU.
- **YAML reader: `yaml` 2.9.1** (eemeli/yaml), failsafe schema (every value stays text; no `yes` to true), imported
  on first parse only. It gives anchors, tags, aliases, duplicate keys and line positions. Comark's own front matter
  plugin was refused: it uses js-yaml, resolves anchors silently, ignores invalid YAML with a console warning and gives
  no positions.
- **Problem codes.** The 10 body codes the editor already shows, plus `IMAGE_NOT_UPLOADED` (a relative image path;
  in saves too, so the editor says the same as the check), `FRONT_MATTER_IN_BODY` (a body that still starts with
  front matter: `lesson.update` refuses it, so a client that forgot to split the file can't store the YAML as a
  divider and a heading), and file codes `FORMAT_MISSING`, `FORMAT_UNSUPPORTED`, `FRONT_MATTER_INVALID`,
  `FIELD_NOT_ALLOWED`, `FIELD_MISSING`, `FIELD_INVALID`. Each has a fix sentence (`LESSON_PROBLEM_FIXES`).
- **Line numbers: front matter only.** A front matter problem carries `line` (the YAML reader's positions). Body
  problems don't yet: Comark keeps positions only in streaming mode and only the end line of top-level blocks, and
  problems are deduplicated per element. `line` is optional, so body lines can come later inside v1.
- **Public check: `POST /api/lesson-format/v1/check`.** Plain HTTP and JSON (curl-friendly), anyone, no account, stores
  nothing. Takes `{ "file": "..." }` or the file as `text/markdown`, at most 256 KB; answers
  `{ ok, format, lesson, problems, moreProblems? }`, at most 50 problems (`moreProblems` counts the rest). Thin route, then the `lesson-format` feature's service, which calls the courses
  feature's `checkFormatDocument` through its `index.ts`: the same allowlist as a save, except that with no lesson an
  image passes by the shape of a lesson upload (the save checks ownership again). Policy `lessonFormat.check: anyone`,
  asked for a visitor; the route never reads the session.
- **Origin exemption by exact path.** `ORIGIN_EXEMPT_POSTS` lets a POST to that path through with any Origin or none.
  Safe because the handler stores nothing and reads no cookie. No CORS headers, so other sites' pages can't read
  the answer.
- **Rate limit: `RATE_LIMIT_FORMAT`, 20 a minute per client IP, failing closed (503)** like the auth limit: with no
  account, the limit is the only cost guard on a call that parses a whole document.
- **Export: `lesson.exportDocument` (author).** The file with `version`; the import saves through today's
  `lesson.update` with it as `expectedVersion`, so a stale copy gets 409. No new write path.
- **Generated, committed files.** `pnpm format:build` writes `public/lesson-format/v1.json` (a manifest of every
  block, its props and rules, the front matter fields and the problem codes), `front-matter.schema.json` (via
  `@valibot/to-json-schema`; only `trim` has no JSON Schema form), `example.md` (every block; passes the check),
  `SKILL.md` and `public/llms.txt`. A test fails when a committed copy differs from a fresh build.
- **Versioning.** Inside v1 only additions: a block, an optional prop or field, a problem code, an optional problem
  field. Removing or renaming anything, or a stricter check that makes a passing file fail, is `lesson/v2` with a
  converter, and v1 keeps being read.

## Alternatives

- **A full JSON Schema for the document.** The body is Markdown, and several prop checks are functions (link rule,
  video ids, the alt placeholder). The manifest states them in words.
- **API tokens and a write API, an MCP server, an npx CLI.** Tokens are a new auth path (hashing, scopes, revoke) one
  author doesn't need; an MCP server would only wrap the check until it can also import; a CLI means publishing the
  checker as a package. Each waits for a real need (team roles, M19).
- **An author-only check.** An agent would need the author's session cookie, which it should never hold.
- **Lenient front matter** (ignore unknown keys). A typo like `titel:` would pass silently.

## Consequences

- A file's `minutes` is whole minutes and a lesson can have seconds. Export writes `minutesFromSeconds` (at least 1);
  import keeps the lesson's own seconds when the minutes didn't change (`secondsFromMinutes`).
- Images still go in through the editor's upload; a file can't carry them until a package import exists (M19).
- Anyone can spend some Worker CPU on checks, capped per IP. A cross-site page can make a visitor's browser send a
  check (no preflight for `text/plain`), but it can't read the answer and it counts against that visitor's IP.
- Adding a block now ends with `pnpm format:build` ([markdown-lessons.md](../markdown-lessons.md#how-to-add-a-block)).
