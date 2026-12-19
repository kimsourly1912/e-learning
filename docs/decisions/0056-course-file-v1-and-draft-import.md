# 0056. A course file format (course/v1) and import as a new draft

Accepted on 2026-12-19 (owner's picks in the M19 plan). Builds on [0052](0052-public-lesson-format-v1.md) and
[0054](0054-addresses-use-row-ids.md).

## Context

Authors want AI agents to write whole courses, not one lesson at a time. M18 gave agents a lesson file and a public
check, but building a course still means creating every section, lesson, quiz and exam question by hand. The server
must stay the judge: an agent holds no session and there are no API tokens yet. A course file is untrusted input from
the internet (a zip), so unpacking is a security boundary, not a convenience.

## Decision

- **One file, `course/v1`:** a .zip of one folder. `course.json` at the top holds the course fields and the outline
  in order (sections; document, video and quiz lessons; quiz questions; exam questions per section). Each document
  lesson is a `lesson/v1` file under `lessons/`; images sit under `images/`. A zip with one wrapper folder (as
  right-click > Compress makes it) is read as that folder. Any other folder, `..`, a leading `/`, a drive letter, a
  backslash, a name over 300 characters or a name that appears twice is refused. Folders, `__MACOSX/` and `.DS_Store` are skipped; other files no path names are ignored and
  listed in the answer.
- **Strict contract, like lesson front matter:** one Valibot schema (`shared/documents/course-file.ts`) is the
  server's check and, through `@valibot/to-json-schema`, the published JSON Schema. Unknown fields are refused, all of
  them, with the closest field suggested. No ids, slugs, versions or status: the server makes ids and every import
  is a draft. Questions use the editor's `questionInputSchema`; exam questions have no explanation. Inside v1 only
  additions; anything that would make a passing file fail is `course/v2` (as 0052).
- **Lesson files in a course file:** checked by `parseLessonFile` and the same allowlist a save uses. `minutes` is
  required there. A lesson may show a package image by a path relative to itself (`../images/a.png`); the import
  uploads a copy for that lesson and rewrites the path to it, and the allowlist then sees the lesson's own upload. A
  lesson file on its own still refuses relative images (`IMAGE_NOT_UPLOADED`), so `lesson/v1` doesn't change. The
  `version` and `slug` lines are ignored.
- **Check all, then save once:** `importCourse` unpacks, checks the manifest, every lesson file and every image (by
  its bytes: PNG, JPEG or WebP, 2 MB), and collects up to 50 problems, each with the file, the place ("Section 2
  “Basics”, lesson 3 “Select”, question 2") and a fix sentence. One problem saves nothing. Otherwise images go to R2
  first (as every upload does), then one `runBatch` writes the course (draft, version 1), sections, lessons,
  questions and one `course.import` audit row. If the batch fails, the uploads are deleted at once and the daily
  sweep (`deleteUnsavedUploads`) removes any left. A category is matched by name, case ignored; no match leaves the
  draft without one and says so. A category deleted between the check and the batch gives `CATEGORY_NOT_FOUND`.
- **Re-import makes a new draft.** Nothing is merged or overwritten.
- **Limits:** 10 MB zip (under the 10.5 MB multipart cap), 30 MB unpacked, 300 files, course.json 512 KB, 50 sections,
  200 lessons, lesson file 256 KB, 100 images of 2 MB used at most 300 times, 100 questions per quiz and 1,000 in all.
  The largest allowed file checks in about 2 s of Node CPU and commits in one batch (about 1,250 statements) on local
  D1; staging confirms it.
- **Unzip with fflate 0.8.4** (`unzipSync` with a `filter`). The filter sees each entry's declared size from the
  central directory before anything is inflated, so the file count and unpacked total are refused first, and fflate
  inflates into a buffer of exactly the declared size, so an entry can't grow past what was counted. A stored
  (uncompressed) entry is copied at its compressed size whatever it declares, so that size is counted for it. An
  answer lists at most 50 unused files and counts the rest (`moreIgnoredFiles`). It lists none while the file has
  problems: the check stops early then (a broken course.json names no lesson, a missing cover is never read), so
  "unused" would be wrong.
- **Who:** policy `course.import` uses `author`. `rpcBodyRule` already refuses a multipart body from anyone else
  before reading it. Team roles later change this one policy line.
- **Public check:** `POST /api/course-format/v1/check` (policy `courseFormat.check`: anyone) takes the zip as the
  body, runs the same checks, stores nothing, reads no cookie and is exempt from the origin check by exact path. Its
  own limiter `RATE_LIMIT_COURSE_FORMAT`, 5 a minute per IP, fails closed. `pnpm format:build` writes
  `public/course-format/` (manifest, JSON Schema, an example folder that passes and imports) and course sections in
  SKILL.md and llms.txt; a test fails when they are stale.

## Alternatives

- **YAML manifest:** easier to hand-write, but the outline and questions are nested, YAML has many ways to write the
  same thing, and lesson front matter already refuses nesting. JSON has one parser and a standard schema.
- **One JSON file with each lesson's Markdown inside:** no zip to unpack, but escaped Markdown is hard for people and
  agents to read and edit, it can't carry images, and it would fork the lesson format instead of reusing `lesson/v1`.
- **Replace a draft from a file:** keeps the course id, but needs the draft's version (409 when stale) and deleting its
  old rows in the same batch. Safe, but more code for a small gain; it comes with API keys.
- **API tokens now:** would let agents import without the app, but tokens need their own storage, expiry, revoke,
  scope and audit. The next milestone builds them and calls the same `importCourse`.
- **Streaming unzip:** fflate's `Unzip` reads local headers, which a hostile zip can make disagree with the central
  directory; the whole file is already in memory (10 MB), so `unzipSync` with a filter is simpler and safer.

## Consequences

- Agents can write a whole course and check it with `curl` before the author imports it.
- An import can't change a published course or anyone's progress: it only adds rows with new ids.
- The 5-a-minute check is the cost guard for unauthenticated unpacking; an outage of that limiter refuses checks.
- Lesson PDFs, course export, updating a course from a file and team roles wait for later milestones.
