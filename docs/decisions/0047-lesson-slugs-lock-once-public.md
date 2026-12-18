# 0047: Lessons have a slug, unique per course, locked once set

Status: Superseded by [0054](0054-addresses-use-row-ids.md) (2026-12-18, M20). Was: accepted (2026-12-16, M15). Follows [0020](0020-course-slug-locked-at-first-publish.md) for lessons.

## Decision

- `lessons.slug`: the course slug's format, unique per course with `(course_id, slug)`, removed lessons included,
  so an old address never points at another lesson. A new lesson gets one from its title (`uniqueSlugFromTitle`,
  `-2`, `-3` on a clash); the author may change it (`lesson.update`, 409 `SLUG_TAKEN`).
- `lessons.slug_locked_at`: once set, the trigger `lessons_slug_locked` refuses changing the slug or clearing the lock
  (409 `SLUG_LOCKED`). M16 sets it when a lesson first becomes public; M15 never sets it.
- **When it is set (M16):** every `course.publish` locks the course's live lessons that aren't locked yet, in the
  publish batch (`lockLessonSlugsOfCourseStatement`); `lesson.create` in a published course locks the new lesson in its
  insert (the course's status is read inside the SQL, so a publish in between can't be missed); migration 0014 locked
  the live lessons of courses already published at its deploy. A lesson added while a course is unpublished locks at the
  next publish. The lock never bumps the lesson's version: an open author tab still saves, only a slug change is
  refused.
- **Addresses (M16):** a document of a published course is public at `/courses/<course>/<lesson slug>`; every other
  lesson opens in the player at `/learn/<course>/<lesson id>`. Player addresses keep the id for now (owner, Dec 16;
  readable player addresses are for a later milestone). `shared/utils/lesson-pages.ts` (`lessonHref`) decides where a
  link goes, and `server/middleware/25.lesson-addresses.ts` sends 301 (old player address of a public document) and
  302 (a video or quiz lesson's `/courses/` address) before any page renders.
- `lessons.description`: up to 160 characters, empty by default, for the search snippet (M16).

## Why

- Public lesson pages (M16) are addressed by slug and indexed; a changed address breaks links and search results.

## Consequences

- The database is the final guard: the unique index and the trigger hold even if the service check is skipped.
