# 0022: Course title search uses instr, not LIKE

Status: accepted (2026-12-11, M6).

## Context

[data-model.md](../data-model.md#course-content) planned the catalog's title search as `title like '%' || ? || '%'`, with
the search box capped at 40 characters because D1 caps a LIKE pattern at 50 bytes. Two problems showed up when
building it:

- The cap is in bytes, not characters. 40 Khmer letters are 120 bytes. On local D1 a LIKE with that pattern fails
  the query (checked in M6), so a visitor typing in Khmer would get a 500.
- In LIKE, `%` and `_` typed by a visitor are wildcards: a search for `%` matches every course, and `in%sql`
  matches "Intro to SQL". Escaping them (`ESCAPE '\'`) makes the pattern longer still.

## Decision

Search with `instr(lower(title), lower(?)) > 0` (`listPublishedCourseRows` in
`server/features/courses/catalog.repository.ts`). It is a plain substring test: every character matches only
itself, and there is no pattern length limit. The 40-character cap stays as the product rule (plan M6), checked by
`catalogSearchSchema` in `shared/catalog.ts` on the server (400 `VALIDATION_FAILED` at 41) and in the search box.

Like LIKE, `lower()` folds ASCII letters only, so "sql" finds "SQL" but non-Latin case is matched as typed.

## Alternatives

- **LIKE with escaping and a byte check** (refuse a search over about 48 bytes). Works, but a visitor's limit would
  depend on their script, and the escaping is easy to get wrong.
- **D1 full-text search (FTS5).** Better ranking and word matching, but a virtual table to keep in step with
  `courses` for a catalog the author fills by hand. Worth it only if the catalog grows large.

## Consequences

- Tests: `catalog.service.test.ts` (`%` and `_` are plain text, case is ignored) and `courses.d1.test.ts` (40 Khmer
  letters and `%` on local D1).
- Still a full scan of `courses`, as data-model.md expected for a small table.
