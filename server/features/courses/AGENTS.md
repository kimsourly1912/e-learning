# Courses feature: traps

- Find a course by id **and** owner (`content-target.service.ts`); someone else's is 404. Check: `tests/course-ownership.rpc.test.ts`.
- A course that has left draft is edited only through its update: take the tables from the `ContentTarget`, never
  import a live table into a write path. A trigger refuses live writes while an update is open ([0059](../../../docs/decisions/0059-private-course-updates-in-update-tables.md)).
  Check: `tests/course-updates.service.test.ts`.
- Every edit in a draft moves `courses.version`, by trigger: don't add it by hand a second time, and a new table of
  content needs its triggers ([0072](../../../docs/decisions/0072-a-drafts-version-counts-every-edit.md)). Check: `tests/course-replace.service.test.ts`.
- An archived course is read-only: triggers refuse every content write (`COURSE_ARCHIVED`), so write content through
  `runCourseBatch` or `runContentBatch`, and give a new content table its triggers
  ([0086](../../../docs/decisions/0086-archive-and-permanent-delete.md)). Check: `tests/course-archive.service.test.ts`.
- Learners read live rows that aren't removed. Content learners used is soft-removed, not deleted
  ([0016](../../../docs/decisions/0016-author-content-delete-then-soft-remove.md)). Check: `tests/lessons.service.test.ts`.
- D1 takes 100 bound parameters: a list of ids goes as one JSON parameter or in pieces. An author may have more than 100
  courses. Check: `tests/courses.d1.test.ts`.
- Only a file on the allow list reads answer keys; a new one goes there with its reason. Check: `test/unit/answer-keys.test.ts`.
- `course.version` in the author view is the update's when one is open; Unpublish, Publish again, Archive, Restore and Delete send
  `liveVersion`. Check: `app/features/authoring/tests/course-draft-version.test.ts`.
- A picture is cleaned (`bytesToStore`) right before `files.put`, on every way in
  ([0077](../../../docs/decisions/0077-server-strips-picture-metadata.md)). Check: `tests/pictures.test.ts`.
- This feature imports nothing that imports it: `progress` does. A count it needs from progress comes in through the
  procedure ([0080](../../../docs/decisions/0080-layer-contract-and-migration-checks.md)).
  Check: `test/unit/architecture.test.ts` (its exceptions); else review.
