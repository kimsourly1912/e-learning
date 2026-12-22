# 0072. A draft's version counts every edit

Accepted on 2026-12-22 (owner's decisions in the public API plan). Extends the version rule of
[0059](0059-private-course-updates-in-update-tables.md) to drafts. Builds on
[0012](0012-batch-guards-inside-sql.md) (batch guards) and [0058](0058-api-keys-for-course-import.md) (replace).

## Context

In a draft, saving, adding, moving or removing a section, lesson or question moved only that row's own version.
`courses.version` stayed. Replacing a draft from a course file is guarded by `courses.version` alone, so a file sent with
the version from before the author's edit was accepted and the edit was deleted, with no 409. It reached all three
callers: `POST /api/v1/courses/replace`, "Replace from file" in the author area, and the upload after Allow (0066).
Private updates didn't have the bug: triggers move `course_updates.version` on with every change to an update row.

## Decision

- **Triggers** (migration 0022): after any insert, update or delete on `sections`, `lessons` or `questions`, the
  course's version moves on by one and `updated_at` is set, only while its status is `draft`. Publishing an update writes
  the live rows of a course that has left draft, and must not move its version a second time.
- **`file_version`** on `courses` and `course_updates`: the version right after the last course file was saved there. Null
  means no file ever was. It is set as the last content step of the import's and the replace's batch, and it is the
  version they answer. They don't answer the current version, which may already hold another tab's save. An update that a
  person starts gets null. No rule reads it yet and no API shows it.
- **An update's version starts just above the live version**, not at 1. Both now grow by one per row, so starting at 1 the
  update could reach the number of the live course, and a replace sent with the live version would delete the update's
  edits: the same bug in another place.

## Alternatives

- **A second counter only for files.** Details saves would never conflict with a lesson edit, but every caller would have
  to keep and send two numbers.
- **A check in each service.** No triggers, but every new write path could forget it. A trigger can't be forgotten.

## Consequences

- With unsaved details in one tab, a lesson saved in another tab makes the details save answer 409. The page keeps the
  typed text and offers "Load the latest version". Updates already worked this way.
- One extra row update for each content row written in a draft. The largest import (1,250 statements) is not measurably
  slower on local D1.
- A version is an opaque number: it grows by more than one per save (a reorder moves it once per row). Callers must send
  the number they were given, never one they worked out. An import no longer answers 1.
- `file_version` can be compared with `version` only for a draft or an open update. Publishing moves the live version
  without touching it.
- A number read from one update can match a later update of the same course, so every replace also names the update: the
  upload after Allow (0066), the API (0073) and "Replace from file" on the author page.
