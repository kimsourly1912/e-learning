# Feature standard

How to plan and build one feature. Copy the template into the pull request description (or a short plan in the
chat) before writing code.

## Template

```md
## Feature: <name>

Problem: what the user can't do today.
Spec rules: links to the spec.md sections this feature follows.
Tables: new or changed tables (names from data-model.md), with their constraints.
Procedures: name, policy, input, output, errors.
Pages: routes and render mode (SSR or SPA).
Writes: for each use case, the statements in its one db.batch and the guards.
Edge cases: missing rows, deleted parents, stale version, double submit, wrong state, other user's data.
Tests: one per guard (see verification.md), plus rules tests for pure logic.
Open questions: anything the spec doesn't answer (also added to open-questions.md).
```

## Steps

1. Read the spec sections and the tables in [data-model.md](data-model.md).
2. Fill the template. Any unanswered product rule goes to [open-questions.md](open-questions.md); stop and ask.
3. Schema and migration first. Read the generated SQL by hand.
4. Repository (reads run, writes return statements), then rules (pure), then service (one batch), then
   procedures (one policy each), then mappers.
5. Tests for each guard. Prove a security, permission or data-integrity guard by removing it once.
6. UI last, in `app/features/<feature>/`.
7. Update [current-state.md](current-state.md) in place (change only the lines that changed).

## Worked example: Categories

```md
## Feature: Categories

Problem: courses need a category so the catalog can filter by it.
Spec rules: spec.md "Catalog and course pages", "Author tools".
Tables: categories (id, slug unique, name, position, version, created_at, updated_at).
  courses.category_id -> categories.id on delete restrict (a used category can't be deleted).
Procedures:
  category.list    policy category.list    (public)  -> [{ id, slug, name }]
  category.create  policy category.create  (author)  input { name, slug }
  category.update  policy category.update  (author)  input { id, expectedVersion, name, slug }
  category.delete  policy category.delete  (author)  input { id, expectedVersion }
Pages: category list and form in the author area (SPA).
Writes:
  create: insert category + audit event, one batch. Duplicate slug -> 409 SLUG_TAKEN (unique index is the guard).
  update: update ... where id = ? and version = ?; 0 rows -> 409 VERSION_CONFLICT.
  delete: refused with 409 CATEGORY_IN_USE if a course uses it (restrict key is the guard).
Edge cases: two tabs editing; slug already used; delete while a course points at it; learner calling create.
Tests: duplicate slug refused by the database; stale version gives 409; delete of a used category refused;
  a learner gets FORBIDDEN on every author procedure.
Open questions: none.
```
