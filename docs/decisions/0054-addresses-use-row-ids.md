# 0054. Course and lesson addresses use the row's id

Accepted on 2026-12-18 (owner, M20). Supersedes [0020](0020-course-slug-locked-at-first-publish.md) and
[0047](0047-lesson-slugs-lock-once-public.md). Its redirects are replaced by
[0083](0083-one-address-for-every-lesson.md): every lesson of a published course lives under `/courses/`, and every
redirect is a 302.

## Context

Course and lesson addresses were built from slugs. A slug was unique (per course for lessons) and locked once the
course or lesson was first public, so a shared link never broke. Authors paid for it: they had to pick a slug, a typo
was permanent, and two lessons with the same title in a course needed different slugs. Re-importing a lesson file
(decision 0052) failed when its `slug` line clashed with another lesson or with a locked slug. Most authors don't know
what a slug is.

## Decision

- **Addresses use ids only.** `/courses/<course id>`, `/courses/<course id>/<lesson id>`,
  `/learn/<course id>/<lesson id>` and `/learn/<course id>/exam`, with the row's UUID v7 (`newId()`). An id never
  changes, so a title change never breaks a link and needs no redirect.
- **One builder and one parser per address kind** in `shared/utils/lesson-pages.ts`: `courseHref`, `publicLessonPath`,
  `playerLessonPath`, `examPath`, `lessonHref` (which of the two lesson pages), and `parseCoursePath`,
  `parsePublicLessonPath`, `parsePlayerLessonPath`, `parseExamPath`. A parser accepts only a well-formed UUID and
  lower-cases it, so the server never looks up anything else. Every link in the server (outline, sitemap, canonical,
  redirects) and the app is built with these.
- **A lesson address names its course.** `/courses/<course id>/<lesson id>` answers 404 unless the lesson belongs to
  that course, so one lesson never has two addresses. Unpublished courses and removed lessons answer 404 to visitors,
  as before.
- **The slug columns stay, hidden.** A table `CHECK` names `courses.slug` and `lessons.slug`, so dropping them means
  rebuilding both tables. The server writes them from the title (`hiddenSlugFromTitle`: `slugFromTitle`, or `course`
  / `lesson` for a title with no Latin letters or digits) on create and on every title change, in the same versioned
  statement. No address, view or form shows them. They are not unique.
- **Migration 0015** drops the triggers `courses_slug_locked` and `lessons_slug_locked` and the unique indexes
  `courses_slug_unique` and `lessons_course_slug_unique`. `lessons.slug_locked_at` stopped being read or written, but
  the column stayed. **Migration 0016** drops it, in its own PR after M20 was deployed: migrations run before the new
  code, and the code live during the M20 deploy still read that column, so a drop in the same deploy would have broken
  lesson pages and could not be rolled back (server/AGENTS.md).
- **Lesson file v1:** the front matter `slug` field stays valid (v1 is additions only, 0052) and is ignored, whatever
  its value. Export no longer writes it. The generated format files mark it deprecated.
- **Redirects** stay keyed by ids: a public document opened at its player address gets 301 (an hour's cache); a video or
  quiz opened at a `/courses/` address gets 302 to the player. Both keep the query string.

## Alternatives

- **Words plus a short id** (`/courses/intro-to-sql-x7k2`): readable, and the words can follow the title while the
  id finds the row. But every address then has two parts to keep right, a stale word part needs a redirect to the
  canonical form, and authors would still see a slug-like field. More code for a small search gain.
- **A slug that follows the title, with a history table** (`course_slug_redirects`): readable addresses that never
  break. Needs a table, a lookup on every miss, rules for reusing an old slug, and the same unique-slug clashes on
  import.
- **Keep the lock** (0020, 0047): no new code, but authors keep the slug field, a typo is permanent and imports keep
  failing on slugs.

## Consequences

- Addresses are not readable. Search engines read the page's title and description; the address carries no words.
- Slug addresses of courses already public (production and staging) stop working: there are no slug redirects.
  The site has not launched, so only test links are affected.
- `isSlugLocked`, `lockLessonSlugsOfCourseStatement`, `uniqueSlugFromTitle`, `SLUG_LOCKED` and `SLUG_TAKEN` are gone,
  and `course.create`, `course.update` and `lesson.update` take no slug. Category slugs are unchanged.
- An agent's lesson file may still carry `slug:`; it saves, and the import window says once that the line is ignored.
- **Author screens show no slug.** New course, course settings and the lesson settings panel have no slug box. Each
  course and lesson has a read-only Address with Copy and Open. On a draft course the box says the address goes live
  when the course is published, and leaves Open off, except for a video or quiz lesson, whose player address the
  author can read on a draft (owner, Dec 18).
- **Replace anyway.** An import file written from an older version of the lesson is not loaded by default, because
  Save would get 409. Replace anyway loads it against the page's own version, so Save still gets 409 if the lesson
  changed after the page opened. The author chooses; nothing newer is lost behind their back.
