---
name: course-import
description: Write a whole course (format course/v1) for https://learn.angder.app, check it, import it as a draft with the author's API key, and replace that draft later. Use when asked to make or update a course on this site.
---

# Course import with an API key (course/v1)

A course is one .zip: `course.json`, lesson files under `lessons/` and images under `images/`. With
the author's API key you import it as a new draft, or replace a draft you imported before. A key can do nothing else:
it can't publish, delete, edit single lessons or read answers. The author reviews and publishes the draft.

## The key

- Read it from the `ELEARNING_API_KEY` environment variable. Never write it in a file, a commit, a log or the chat, and
  never print it. If the variable is missing, ask the author to set it.
- The author makes keys on the API keys page. A key starts with `el_`, lasts 7, 30, 90 days, and
  may be allowed to replace drafts or not.
- Send it only as `Authorization: Bearer $ELEARNING_API_KEY`, only to https://learn.angder.app.

## Steps

1. Write the course: read https://learn.angder.app/lesson-format/SKILL.md ("Whole courses") and the manifest
   https://learn.angder.app/course-format/v1.json.
2. Zip the folder and check it, until `ok` is true (no key needed, 5 calls a minute):

   ```bash
   cd my-course && zip -r ../my-course.zip . && cd ..
   curl -sS -X POST https://learn.angder.app/api/course-format/v1/check -H 'content-type: application/zip' --data-binary @my-course.zip
   ```

3. Import it as a new draft:

   ```bash
   curl -sS -X POST https://learn.angder.app/api/v1/courses/import \
     -H "Authorization: Bearer $ELEARNING_API_KEY" -H 'content-type: application/zip' --data-binary @my-course.zip
   ```

   201: `{ "courseId", "version", "editUrl", "notes" }`. Keep `courseId` and `version`: a replace needs both. Give
   the author the `editUrl` (a path on https://learn.angder.app) and the notes (an unmatched category, what still blocks
   publishing, ignored files). Every import makes another draft: to change the course, replace it instead.
4. Replace the draft later (the key must allow replace):

   ```bash
   curl -sS -X POST "https://learn.angder.app/api/v1/courses/replace?courseId=$COURSE_ID&expectedVersion=$VERSION" \
     -H "Authorization: Bearer $ELEARNING_API_KEY" -H 'content-type: application/zip' --data-binary @my-course.zip
   ```

   200: `{ "courseId", "version", "notes" }`. The course keeps its id; keep the new `version` for the next replace.
   Only a draft can be replaced.

## Errors

Every error is `{ "code", "status", "message", "data": { "requestId" } }`.

- 400 `COURSE_FILE_INVALID`: `data.problems` lists what to fix, as the check does. Fix them and send again.
- 401 `API_KEY_INVALID`: the key is missing, wrong, expired or revoked. Stop and ask the author for a new key.
- 403 `FORBIDDEN`: this key may not do that (for example replace), or its owner is no longer the author. Stop and ask.
- 409 `VERSION_CONFLICT`: the draft changed since your version (the author edited it). Stop: ask the author, or import a
  new draft instead. Never guess a version and never retry with another one.
- 409 `COURSE_NOT_DRAFT`: the course is published or unpublished and can't be replaced. Ask the author, or import a new
  draft.
- 413 `PAYLOAD_TOO_LARGE` (over 10 MB) and 415 `UNSUPPORTED_MEDIA_TYPE` (send `application/zip`).
- 429 `RATE_LIMITED`: wait the seconds in the `retry-after` header. Limits: 20 calls a minute per
  IP, and 30 calls per key until the key has had an hour without calls.
