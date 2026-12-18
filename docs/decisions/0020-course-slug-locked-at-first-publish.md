# 0020: A course slug is locked once the course is first published

Status: Superseded by [0054](0054-addresses-use-row-ids.md) (2026-12-18, M20). Was: accepted for review (2026-12-11, M5). The owner may reverse it in the M5 review; the undo steps are below.

## Context

M4 let the author change a slug at any time. Once a course is published (M6 makes it public), a new slug breaks
shared links and search results to the old course page. [open-questions.md](../open-questions.md) recommended
option (a): lock the slug at first publish. The M5 task asked to build that recommendation with `course.publish`
and keep it easy to change.

## Decision

- The slug is locked once `courses.published_at` is set. `course.publish` sets it on the first publish only
  (`coalesce(published_at, now)`), and unpublishing does not clear it, so the slug stays locked after an unpublish.
- **Service:** `isSlugLocked(course)` in `server/features/courses/publish.rules.ts` is the one switch. `updateCourse`
  refuses a different slug with 409 `SLUG_LOCKED`; sending the same slug is fine.
- **Database:** migration `0005_course_slug_lock.sql` adds the trigger `courses_slug_locked`, which aborts any
  `UPDATE` that changes the slug of a row with `published_at` set (`RAISE(ABORT, 'COURSE_SLUG_LOCKED')`). The
  service maps that abort to the same `SLUG_LOCKED` error, so a race past the service check still ends cleanly.
- **UI:** the slug field on `/author/courses/<id>` is disabled when the course view says `slugLocked`, with a short
  reason under it.

## Alternatives

- **(b) Allow the change and keep old slugs as redirects** (a `course_slug_redirects` table). Keeps links working
  but adds a table, a lookup on every course page miss and rules for slug reuse.
- **(c) Allow it with a warning.** Simplest, but old links break.
- **Lock only while published** (unlock after unpublish). Old links would still break on a republish.

## Consequences

- A typo in a slug must be fixed before the first publish. After that, only a new course (or the undo below) helps.
- A SQLite `CHECK` cannot compare old and new values, hence the trigger. It is the only trigger in the schema.

## How to undo

If the owner picks (b) or (c):

1. Make `isSlugLocked` return `false` (or delete it and its two callers in `courses.service.ts` and
   `courses.mappers.ts`).
2. Add a migration with `DROP TRIGGER IF EXISTS courses_slug_locked;` (never edit `0005`, it has run).
3. Remove the `slugLocked` field from the course view contract and the disabled state on the author page, or leave
   it always `false`.
4. Delete or rewrite the slug tests in `publish.service.test.ts` and `courses.schema.test.ts`, and mark this
   decision superseded.
