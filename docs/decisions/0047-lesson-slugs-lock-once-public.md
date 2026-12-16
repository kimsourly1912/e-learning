# 0047: Lessons have a slug, unique per course, locked once set

Status: accepted (2026-12-16, M15). Follows [0020](0020-course-slug-locked-at-first-publish.md) for lessons.

## Decision

- `lessons.slug`: the course slug's format, unique per course with `(course_id, slug)`, removed lessons included,
  so an old address never points at another lesson. A new lesson gets one from its title (`uniqueSlugFromTitle`,
  `-2`, `-3` on a clash); the author may change it (`lesson.update`, 409 `SLUG_TAKEN`).
- `lessons.slug_locked_at`: once set, the trigger `lessons_slug_locked` refuses changing the slug or clearing the lock
  (409 `SLUG_LOCKED`). M16 sets it when a lesson first becomes public; M15 never sets it.
- `lessons.description`: up to 160 characters, empty by default, for the search snippet (M16).

## Why

- Public lesson pages (M16) are addressed by slug and indexed; a changed address breaks links and search results.

## Consequences

- The database is the final guard: the unique index and the trigger hold even if the service check is skipped.
