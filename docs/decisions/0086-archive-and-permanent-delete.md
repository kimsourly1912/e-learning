# 0086. Archive a course, and delete it for good

Accepted on 2026-12-28 (owner's decisions in the request for this change; the agent's own picks are marked). Changes
[0016](0016-author-content-delete-then-soft-remove.md) ("only a draft can be deleted") and the course list of
[0073](0073-keys-list-courses-and-name-the-update.md). Builds on [0059](0059-private-course-updates-in-update-tables.md)
(update triggers) and [0068](0068-suspend-revoke-and-take-down.md) (takedown).

## Context

An author could delete a draft and only unpublish anything else. A course they were done with stayed in their list for
good, and one that nobody ever started could never go away.

## Decision

- **Archive** is a nullable column, `courses.archived_at` (migration 0026), not a status: a new status changes a table
  check, which rebuilds `courses`, and a rebuild on D1 acts on every table that points at it. Only the owner archives and
  restores, on a draft, published or unpublished course, at the version they saw (`liveVersion`).
- **Archiving a published course unpublishes it in the same statement**, so learners who started it finish it by the rule
  an unpublished course already has. Restore only clears the column: the course is a draft or unpublished.
- **Read-only is enforced twice.** The services answer 409 `COURSE_ARCHIVED` before they do any work. Triggers refuse the
  same writes in the database (`RAISE(ABORT, 'COURSE_ARCHIVED')`), so an edit whose check ran just before the archive
  changes nothing: content columns of `courses`, every insert, update and delete on `sections`, `lessons` and `questions`,
  and on `course_updates`. The `update_*` tables need none: each of their writes moves `course_updates.version` on, which
  is refused. One more trigger refuses `published` together with archived, and a restore straight to published.
- **The API's course list keeps an archived course, marked `archived`** (owner, 2026-12-28, after a review). Left out, a script
  that looks a course up by title would find nothing and import a second copy. The scripts in the docs stop instead. The
  Allow page (0066) hides archived courses, since there a person picks one to replace.
- **Archive and restore aren't edits:** `file_version` moves with the version when the two were equal, so a draft from a
  course file isn't listed as `editedOnSite` afterwards.
- **An open update stays** and follows the live version, so nothing in it is lost by an archive and a restore.
- **Delete permanently** takes a draft, or an archived course no learner started. The guards are in the delete itself:
  owner, version, not taken down, draft or archived. The `restrict` keys from progress, exam tries and certificates are
  the learner guard: a learner who starts at the same moment makes the delete fail with 409 `COURSE_HAS_LEARNERS`, and no
  count has to be kept right. Everything else the course owns goes with it (cascade): content, open update, reports. Its
  files, those of the open update too, are queued for deletion from R2 in the same batch.
- **A course the admin took down can't be deleted** (409 `COURSE_TAKEN_DOWN`): the admin may still need it.
- The page asks for the course's title before a delete. That only slows a mistake down, so the server isn't sent it.
  `course.hasLearners` tells the page beforehand why a delete would be refused; the delete never trusts it.

Agent picks, owner to confirm:

- A taken-down course can be archived. The admin can take down and restore an archived course; it stays archived.
- The admin's course list shows an archived course as unpublished, with no mark of its own.
- Account deletion keeps its rule: any course that has left draft blocks it, archived or not. The message says to archive
  and delete a course no learner started. Archived drafts go with the account, like other drafts.

## Alternatives

- **An `archived` status:** a rebuild of `courses` (above), and a restore couldn't tell a draft from an unpublished course.
- **Only a check in each statement's `where`:** content rows are written by about 30 statements, which would each need
  it, and the next one could forget it. A trigger can't be forgotten.
- **Count the learners before a delete:** a learner who starts between the count and the delete would be missed, and a new
  learner table would have to join the count.

## Consequences

- A new table of course content needs its archive triggers, as it needs those of 0072.
- Before rolling back to code older than this, restore archived courses (`server/db/AGENTS.md`): the old code would list
  them as normal, and every edit would fail on the triggers.
