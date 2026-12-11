# 0012: Row-count guards run inside the SQL batch

Status: accepted (2026-12-11, M2).

## Context

Writes for one use case run in one `db.batch` with guards such as "exactly one row changed"
([architecture.md](../architecture.md)). D1 runs a batch as one transaction and commits it before the
Worker sees any row counts, so a check in JavaScript after the batch is too late to roll anything back.

## Decision

`runBatch` (`server/utils/batch.ts`) puts a guard statement after each guarded step:

```sql
INSERT INTO batch_guard (name, expected, actual) VALUES ('guard', 1, changes())
```

`batch_guard` is a view with an `INSTEAD OF INSERT` trigger (migration `0001_batch_guard.sql`) that runs
`RAISE(ABORT, 'BATCH_GUARD_FAILED')` when `actual <> expected`. `changes()` is the row count of the statement just
before, so the whole batch rolls back. The view stores nothing. `runBatch` turns the error into a
`BatchGuardError`; the service decides what it means (usually 409) and re-reads if it must tell "missing" from
"stale".

The guard has no bound parameters: the count is a checked integer written into the SQL. drizzle-orm 0.45's D1
batch crashes on a raw statement with parameters (it calls `.bind` on a statement it never prepared).

## Alternatives

- **Check row counts after the batch:** too late on D1; the changes are already committed.
- **One statement per request, checked one by one:** loses atomicity; a failure halfway leaves half a change.
- **A guard table with a `CHECK (ok = 1)`:** works, but keeps a row per guard that something must clean up.

## Consequences

- Proven on SQLite (libsql) and on local D1 (Miniflare through `getPlatformProxy`); the batch tests run on both,
  because drizzle's D1 batch is separate code that SQLite tests never run.
- A batch reports only that a guard failed, not which one. Services with several guards re-read to explain.
- The guard depends on `changes()`, so each guard must come right after the statement it checks; `runBatch`
  always places it there.
