# 0073. A Replace key lists its author's courses, and a replace names the update

Accepted on 2026-12-22. The owner decided that a key with "Replace drafts" may list its author's courses, and that a script
stops when a person edited the course on the site (public API plan). Changes
[0058](0058-api-keys-for-course-import.md): three routes instead of two, and a 409 is answered by listing instead of by
stopping. Builds on [0059](0059-private-course-updates-in-update-tables.md) (private updates),
[0061](0061-pictures-from-a-file-or-a-link.md) (picture links), [0066](0066-approve-first-then-upload.md) (JSON and the
update id) and [0072](0072-a-drafts-version-counts-every-edit.md) (versions).

## Context

- Publishing moves a course's version. A script that keeps a course up to date then holds a stale number, and no call gave it
  the new one: every later replace was 409.
- A replace checked only the number. A number read from one private update can match a later update of the same course, and
  the author's edits there were deleted.
- Key calls took only a .zip, while the upload after Allow already took JSON.

## Decision

- **`GET /api/v1/courses`** (policy `api.course.list`, scope `course:replace`; no new scope) answers
  `{ courses: [{ courseId, title, status, version, updateId, editedOnSite, archived, createdAt, editUrl }], nextAfter }`: the key
  owner's own courses, newest first, 100 a page (`?after=<courseId>`). With an open update, the title, version and
  `updateId` are the update's. Never lessons, questions, answers, the summary, file keys, `file_version` or the owner's id.
  `archived` came with
  [0086](0086-archive-and-permanent-delete.md). The same checks and limits as the other key calls, on one shared count. It needs no origin exemption: it is a GET.
- **`editedOnSite`** compares `file_version` with `version`, for a draft or an open update: true when a person edited since the
  last course file, or when there never was one. For a course that has left draft with no open update it is null, never
  false: publishing moves the version without `file_version`, so nothing can be said. A replace there only starts a new
  private update, which the author reviews.
- **`updateId` in replace.** The API always tells the service which update the version belongs to: the id sent, or none. A
  missing id means the course itself, so a call without it on an open update is 409. An id sent for a draft is 409 too. The
  id is checked before the pictures are stored and again in the batch's guard. Import and replace answer the `updateId` they
  wrote (null for a draft), taken from the call itself.
- **On a 409 a script lists again.** `editedOnSite` true: it stops and tells the author. False or null: it sends again with the
  listed version and `updateId`. The 409 itself still carries neither.
- **JSON.** Import and replace also take `application/json`, the body of the Allow upload. A stale replace is refused before
  any picture link is opened; the batch guard stays the real protection.

## Alternatives

- **The current version inside the 409:** one call less, but a script could retry blindly and delete the author's edits.
- **A new scope for the list:** one more choice for the author and almost no gain. A key that may overwrite a course can learn
  its title.
- **An idempotency key for import:** the clean answer to a lost reply, but it needs storage. Later: the list lets a script look
  for the title before it sends again.

## Consequences

- **Stricter than before:** a script that replaced an open update with only its version now gets 409 until it sends `updateId`.
- **A leaked Replace key also shows the titles of all its author's courses, drafts included.** Keys still never publish,
  delete, or read lessons, questions or answers.
- **`editedOnSite` can't see a course file the author sent by hand:** it counts as a file, not an edit. A script that keeps its
  last version should compare that too.
- An import-only key can't list, so after a lost answer it must ask its author to look.
- "Replace from file" in the author area sends the update's id too (done in a follow-up).
