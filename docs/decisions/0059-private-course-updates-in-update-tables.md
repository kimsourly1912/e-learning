# 0059. Private course updates live in update tables that reuse the live ids

Accepted on 2026-12-19 (owner's decisions in the M23 plan). Implements [0050](0050-review-private-course-updates-before-publishing.md)
(review private updates before publishing them). Builds on [0012](0012-batch-guards-inside-sql.md) (batch guards),
[0016](0016-author-content-delete-then-soft-remove.md) (soft removes), [0028](0028-exam-tries-copy-questions-and-certificates-latin-names.md)
(exam tries copy their questions), [0054](0054-addresses-use-row-ids.md) (addresses use ids) and
[0058](0058-api-keys-for-course-import.md) (API keys).

## Context

Once a course has left draft, every save used to change what learners read at once. Decision 0050 asks for one private
update per course: the author edits every tab, reviews the changes and publishes them together. Learners must keep
their progress, addresses, points, certificates and open exam tries, all of which point at lesson, section and
question ids.

## Decision

- **Tables.** Migration 0019 adds `course_updates` (one row per course, primary key `course_id`, cascade from
  `courses`) with the course details an update can change, `base_version` (the live course version it started from),
  its own `version` and an `applying` flag; and `update_sections`, `update_lessons`, `update_questions` with the live
  columns and checks minus `removed_at`, keyed inside `course_id` like the live tables, cascading from `course_updates`.
  The column definitions are shared builders in `server/db/schema/courses.ts`, so the two sets can't drift.
- **Same ids.** Start copies the live rows that aren't removed, with their ids and versions (`INSERT ... SELECT`).
  Anything new made inside the update gets its final id at once. Publish therefore needs no id mapping: a row in both
  is changed, a row only in the update is added, a live row the update lacks is soft-removed.
- **Only through an update.** A course that has left draft is edited only through its update, opened with Start update
  (`courseUpdate.start`). Every author edit procedure finds its target (`content-target.service.ts`): a draft writes the
  live tables as before; a course with an open update writes the update tables; one without is 409
  `UPDATE_NOT_STARTED`. Author reads show the update while one is open; learner reads never touch update tables.
- **Versions.** Triggers move `course_updates.version` on with every insert, update or delete of an update row, so
  course-level edits (`CourseView.version` is the update's while one is open), publish and discard guard on one number.
  Publishing or unpublishing the live course moves the update's `base_version` along: status isn't part of an update.
- **Live guard.** Triggers refuse any insert or update on live sections, lessons and questions of a course whose update
  is open and not applying (`COURSE_UPDATE_OPEN`). Old code never makes an update row, so this is safe mid-deploy.
- **Publish**, one batch: (1) claim the update (`applying = 1`) only at the reviewed version, with `base_version` equal
  to the live version and the publish rules holding on the update's own rows (the exam pool only with the exam on);
  zero rows is 409 `VERSION_CONFLICT` or `COURSE_NOT_READY` with the problems; (2) the course row takes the update's
  details, version on, status unchanged; (3) set-based statements change live rows whose columns differ, insert new
  rows (version 1) and soft-remove the rest; a content change moves a row's version on, a move or reorder doesn't
  (as live reorders behave), and unchanged rows aren't touched; (4) outbox R2 deletes for files only the old live
  course used and the render trees of changed or removed lessons; (5) an audit row with counts; (6) the update goes.
  The number of statements is fixed whatever the course's size.
- **Inside an update** the pool size and quiz rules are free, as in a draft; Review shows the problems and publish
  checks them. Saves queue no R2 deletes (the live course may still use the old files). Files stay keyed by course and
  lesson id, shared by both sets; new uploads get new names, so a file is public only while a live row points at it,
  and the author can read the update's files. Discard deletes what only the update used; the daily sweep counts
  update rows as owners and deletes the render trees of updates that are gone.
- **Review** compares the live rows with the update's by id: course detail fields, and sections, lessons and questions
  added, changed (field names, no text diff in v1) and removed; the exam pool size before and after; the problems; and,
  when lessons are added or removed, a warning with the number of learners in progress. It returns the update version
  it describes, which publish sends.
- **API keys.** `course:replace` on a published or unpublished course writes its update, starting one if none is open.
  A course file has no ids, so sections are matched by title, lessons by title and type, quiz questions by prompt within
  their matched lesson and exam questions by prompt, in order; matched rows keep their ids. A key can never start an
  update by itself, publish or discard one. Updates never expire.

## Alternatives

- **A hidden copy course with new ids.** Reuses every table and service unchanged, but publish has to map every new id
  back to the live one, or learners' progress, points, certificates and open exam tries lose their rows. Rejected: the
  mapping is the hard part, and a mistake silently detaches learner history.
- **A JSON snapshot of the course in one column.** Simple to store and discard, but every author procedure, query and
  constraint would need a second, JSON-shaped implementation, and the database could no longer enforce keys, checks or
  the pool rule. Rejected.
- **Direct live saves (status quo).** No new tables, but learners see half-finished work, and a lesson's text, quiz
  and exam can't change together. Rejected by 0050.

## Consequences

- Every author service resolves its target first, and every content repository function takes one (`LIVE_CONTENT` or
  `UPDATE_CONTENT`). The live-only soft removes stay live-only: inside an update a remove deletes the update row.
- Tests that changed a published course directly now start an update, change it and publish it
  (`changeLiveCourse` in the courses test fixtures).
- A course published before M23 with an empty quiz can't publish an update until the quiz has a question or is
  removed: publish checks the same rules as a draft.
- Every change to an update row moves its version on, so the author's page must take the new version from each answer
  before a course-level save.
- A course file replacing a published course uploads its cover and images again under new names, so Review lists the
  cover and documents with images as changed.

## Owner's answers (Dec 19)

The owner confirmed the three choices made in part A ("Go with the picks"):

1. Publishing an update checks every publish rule, empty quizzes and no lessons included. The Dec 11 answer kept
   editing free; editing inside an update still is.
2. A course file replacing a course that has left draft keeps a matched document lesson's PDF (by title and type). New
   and unmatched lessons get none. A draft replace stays as it is.
3. An unmatched category keeps the course's category, and the notes say the name didn't match. The re-uploaded cover
   and images show as changed in Review for v1.
