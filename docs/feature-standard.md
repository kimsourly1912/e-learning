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
6. UI last, in `app/features/<feature>/` (see [App side](#app-side)).
7. Update [current-state.md](current-state.md) in place (change only the lines that changed).

## App side

The rules for route files and `index.ts` are in [app/AGENTS.md](../app/AGENTS.md)
([0071](decisions/0071-thin-pages-and-feature-folders.md)). In `app/features/<feature>/` the kind of file picks the
folder. Create a folder only when it has a file.

| Folder | Holds | Stays out |
| --- | --- | --- |
| `components/` | `.vue` files: the feature's pages (`<Name>Page.vue`) and the parts of a screen, with clear props and events | API calls that the page or a composable already owns |
| `composables/` | `use<Name>.ts`: state that several actions change | Templates |
| `schemas/` | Valibot form schemas, and the form to request mapping | API calls, state |
| `utils/` | Every other `.ts` file: messages, address helpers, rules. Pure where possible | Code a second feature needs without going through `index.ts` |
| `tests/` | The feature's tests | |

`documents/editor/` keeps its own shape: it is a second door, and TipTap loads only through it.

- A page with one load and no save keeps that load in the page component. It needs no composable.
- Add a composable when several actions change the same state: load, save, conflict, publish.
- The state, the form and its version stay together in one composable. If the rule that decides whether the form may
  take a new version is spread over two files, an old save could overwrite newer work.
- Split a component when a rule needs its own test, two screens draw the same part, or one file has two jobs that
  change for different reasons. Line count alone is no reason.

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
