# Reliability standard

What happens on the second press, the second tab, the lost connection and the deploy. Flow and parts:
[architecture.md](../architecture.md#writes-jobs-and-the-outbox).

## Writes

- All writes of one use case run in one `runBatch`: all or nothing. Check: review.
- A rule that must hold at write time is in the SQL, with an `expectRows` guard or a constraint. A check in JavaScript before the batch only gives a better message ([0012](../decisions/0012-batch-guards-inside-sql.md)). Check: the feature's tests, `server/utils/tests/batch.test.ts`.
- Raw SQL with bound parameters crashes drizzle 0.45's D1 batch: use query builders ([0012](../decisions/0012-batch-guards-inside-sql.md)). Check: `server/utils/tests/batch.test.ts` (the guard); else the feature's `*.d1.test.ts`.
- An edit sends `expectedVersion`; a stale one gets 409 `VERSION_CONFLICT`. Check: `test/unit/contracts.test.ts` (inputs) and the feature's tests (the 409).
- A write without a version says why: a create held to one row, a delete of your own thing, or SQL that changes only from the expected state. Check: `test/unit/contracts.test.ts` (the list of exceptions).

## The person in front of the screen

- A 409 keeps what was typed; it is replaced only when the person asks ([UI states](../design/ui-standard.md#ui-states)). Check: `app/features/authoring/tests/course-editor-conflict.test.ts` (the pattern); a new form: its own test.
- A form takes a new version only from the answer to its own change. Check: `app/features/authoring/tests/lesson-editor-versions.test.ts` (the pattern); else review.
- A double press changes nothing twice: the button is busy while the call runs, and the server is safe without it (a unique key, or a guard in SQL). Check: review.
- A second tab is normal, not an attack: it gets a 409 or the same result, never a lost edit or a second payment. Check: the feature's tests.
- After a dropped connection or a 5xx the write may have happened. The message must stay true either way, and the screen reads the server again. Check: `app/features/api-keys/tests/CreateApiKeyDialog.test.ts` (the pattern); else review.

## Outside the database

- D1 can't roll back an email or an R2 delete: queue it with `outboxMessageStatement` in the batch, then `deliverOutboxAfterCommit`. Check: `server/features/outbox/tests/outbox.service.test.ts`; that a new write uses it: review.
- A file is uploaded to R2 before the row that names it; if the batch fails, delete the file. The daily cleanup removes what is left. Check: review.
- Every job is safe to run twice and runs through `runJob`. Check: `server/features/jobs/tests/jobs.service.test.ts`; that a new job is repeatable: its own test.
- A cron is listed in `server/scheduled-tasks.ts` and `wrangler.jsonc`. Check: `server/tests/scheduled-tasks.test.ts`.

## Deploys

- Migrations run before the new code, so each one works with the code still live ([db rules](../../server/db/AGENTS.md)). Check: `test/unit/migrations.test.ts` (drops, renames, rebuilds); else review.
- A rule that old code would break (a new trigger, a stricter constraint) is checked against that old code too. Check: review.
- Say how to undo the deploy: re-deploy the last good commit; migrations stay applied ([db rules](../../server/db/AGENTS.md)). Check: review.

## Logs

- Log through `server/utils/log.ts`: one JSON line, with the request id when there is a request. Check: review.
- Store or log `safeErrorMessage`, never a raw value: a validation error quotes what was sent. Check: `server/utils/tests/log.test.ts`.
- Work after the response (`waitUntil`) catches and logs its own errors. Check: review.

## Before the pull request

- [ ] Each use case is one batch with its guards, and I can say what happens if each step fails.
- [ ] Double press, second tab, stale version and dropped connection were each thought of.
- [ ] Emails and R2 deletes go through the outbox; a new job runs twice safely.
- [ ] The migration works with the live code, and the deploy can be undone.
