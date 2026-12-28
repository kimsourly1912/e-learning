# 0016: Author content is deleted while unused, soft-removed once learners used it

Status: accepted (2026-12-11, M4).

## Context

The data model says sections and lessons get `removed_at` once learners may have used them, and are hard-deleted
only while nothing refers to them; `restrict` keys from learner tables enforce that
([data-model.md](../data-model.md#how-deletes-work)). The learner tables (`lesson_progress`, `quiz_attempts`,
`exam_try_questions`) arrive in M8 to M10, so in M4 nothing refers to a lesson yet. The service still has to pick
one of the two paths, and keep picking correctly when those tables arrive.

## Decision

`removeLesson` and `removeSection` (`server/features/courses/`) first run the hard delete in one batch (guarded
for one row, with the audit event and the outbox messages that delete the lesson files from R2). If D1 refuses it
with a foreign key failure, a `restrict` key from learner data blocked it, so the service runs a second batch that
sets `removed_at` instead (a section and all its live lessons together) with its own audit event. The audit
metadata records `mode: "deleted"` or `mode: "removed"`. Soft-removed rows keep their R2 files, so a remove can be
undone by hand by clearing `removed_at`.

A course has no `removed_at`: only a draft can be deleted (`status = 'draft'` in the delete's `where`), and learner
rows on it give 409 `COURSE_HAS_LEARNERS`. **Changed by [0086](0086-archive-and-permanent-delete.md):** an archived course
that no learner started can be deleted too.

## Alternatives

- **Count learner rows before deleting:** every later milestone would have to add its table to the count; one
  missed table means a failed delete (500) or, worse, a lost history if the key were `cascade`. The keys already
  know.
- **Decide by course status (draft: delete, published: soft remove):** an unpublished course with learners and a
  draft with none would both be wrong in some case, and it duplicates the rule the keys enforce.
- **Always soft remove:** draft outlines would keep dead rows and their R2 files forever.

## Consequences

- When M8 to M10 add learner tables, their keys to lessons and sections must be `restrict` (as the data model
  says); then removal switches to soft remove by itself. Tests prove both paths with a stand-in `restrict` table,
  on SQLite and local D1.
- A remove that falls back runs two batches; the first changed nothing, so the use case is still atomic.
- SQLite doesn't say which key failed, so the fallback is used only on deletes, where the only foreign keys that
  can fail are the children's `restrict` keys.
