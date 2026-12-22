---
name: course-import
description: Write a whole course (format course/v1) for https://learn.angder.app and save it as a draft. With no API key, follow https://learn.angder.app/ai.md. With the author's API key, import it, or replace it later (a published course gets a private update). Use when asked to make or update a course on this site.
---

# Course import (course/v1)

**No API key (no `ELEARNING_API_KEY` variable)? Follow https://learn.angder.app/ai.md instead of this file.** You ask for a code, the
author presses Allow, and you send the course. There is nothing to set up. The rest of this file is for an author who
gave you an API key.

## The key

- Read it from the `ELEARNING_API_KEY` environment variable. Never write it in a file, a commit, a log or the chat, and
  never print it. It starts with `el_`, lasts 7, 30, 90 days, and may or may not allow replace.
- Send it only as `Authorization: Bearer $ELEARNING_API_KEY`, only to https://learn.angder.app. If the author gave you this file from
  another address (for example a staging site), use that address everywhere below and send the key only there.
- A key can import and replace drafts. It can't publish, discard an update, delete, edit single lessons or read answers.

## Steps

1. Write the course (one .zip: `course.json`, `lessons/`, `images/`): read
   https://learn.angder.app/lesson-format/SKILL.md ("Whole courses") and https://learn.angder.app/course-format/v1.json.
2. Zip it and check it until `ok` is true (no key needed, 5 calls a minute):

   ```bash
   cd my-course && zip -r ../my-course.zip . && cd ..
   curl -sS -X POST https://learn.angder.app/api/course-format/v1/check -H 'content-type: application/zip' --data-binary @my-course.zip
   ```

3. Import it as a new draft. 201: `{ "courseId", "version", "editUrl", "notes" }`. Keep `courseId` and `version`, and
   give the author the `editUrl` (a path on https://learn.angder.app) and the notes. Every import makes another draft.

   ```bash
   curl -sS -X POST https://learn.angder.app/api/v1/courses/import \
     -H "Authorization: Bearer $ELEARNING_API_KEY" -H 'content-type: application/zip' --data-binary @my-course.zip
   ```

4. To change that course, replace it (the key must allow replace). 200: `{ "courseId", "version", "notes" }`; keep the
   new `version`.

   ```bash
   curl -sS -X POST "https://learn.angder.app/api/v1/courses/replace?courseId=$COURSE_ID&expectedVersion=$VERSION" \
     -H "Authorization: Bearer $ELEARNING_API_KEY" -H 'content-type: application/zip' --data-binary @my-course.zip
   ```

   A draft is replaced as it is. A published or unpublished course gets the file in its private update (the returned
   `version` is the update's): tell the author to review and publish it. Sections, lessons and questions are matched by
   title (lessons also by type, questions by prompt), so learners keep their progress; a renamed lesson counts as removed
   and added, and its learners lose their progress on it.

## Errors

Every error is `{ "code", "status", "message", "data": { "requestId" } }`.

- 400 `COURSE_FILE_INVALID`: fix what `data.problems` lists and send again.
- 401 `API_KEY_INVALID`, 403 `FORBIDDEN`: the key is wrong, expired or revoked, may not do that, or its owner is no
  longer an author. Stop and ask the author.
- 409 `VERSION_CONFLICT` or `COURSE_NOT_DRAFT`: the course changed since your version. Stop and ask the author, or
  import a new draft. Never guess a version and never retry with another one.
- 413 `PAYLOAD_TOO_LARGE` (over 10 MB), 415 `UNSUPPORTED_MEDIA_TYPE` (send `application/zip`).
- 429 `RATE_LIMITED`: wait the seconds in the `retry-after` header (20 calls a minute per IP,
  30 per key until it has had an hour without calls).
