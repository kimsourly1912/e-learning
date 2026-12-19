# Server rules

- Feature folder files: `index.ts`, `*.procedures.ts`, `*.service.ts`, `*.repository.ts`,
  `*.rules.ts`, `*.mappers.ts`, `*.errors.ts`, `*.types.ts`, `tests/`. Only the files a feature needs.
- Tables: one file per feature in `server/db/schema/<feature>.ts`, re-exported by `index.ts` there. Import
  another feature's table only for a foreign key. A repository imports only its own feature's schema file
  (checked by `test/unit/architecture.test.ts`); other features' data goes through their service.
- Migrations: `pnpm db:generate --name <name>` (custom SQL: add `--custom`). Read the SQL by hand.
  Deploys apply migrations before the new code goes live, so each migration must work with the code
  still live: add tables and nullable or defaulted columns; rename or drop only after a deploy that
  stopped using them.
- drizzle-kit adds an unneeded rebuild of the `courses` table to new migrations. A rebuild on D1 acts on every table
  that points at `courses`, so remove it by hand and say why in a comment, as `0018_api_keys.sql` does.
- Undo a bad deploy: re-run the deploy of the last good commit, or `wrangler rollback` for the code
  (migrations stay applied, hence the rule above); for data, `wrangler d1 time-travel restore` (D1 Time
  Travel: any minute of the last 30 days, 7 on Workers Free). Before rolling back to code older than M23,
  discard open updates (or `DELETE FROM course_updates`): the old code's edits fail on the update triggers.
- Other features: import from their `index.ts` only.
- Contracts (`shared/contracts/<feature>.ts`) hold input/output schemas and the one policy name:
  `contractBase.meta({ policy: "x.y" })`. Add the policy to `server/auth/policies.ts`.
- Procedures call one service function. No rules, no SQL.
- Default deny. No wildcards. Unknown policy = internal error. The RPC handler enforces it.
- Services: rules, version checks, one `runBatch` with `expectRows` guards. A guard failure throws
  `BatchGuardError`; map it to 409. Nothing about HTTP. `now` comes in as an option.
- Repositories: reads run, writes return statements. No rules.
- Rules files are pure and tested without a database.
- Mappers decide what leaves the server. Never send correct answers before a quiz or exam is submitted.
- Time: store UTC milliseconds. Day and week use Cambodia time (UTC+7) through `server/utils/time.ts` only.
- Errors: shared codes in `server/utils/errors.ts`, feature codes in `*.errors.ts` via `appError`.
  5xx carry no details, only the request id. Every API error is `{ code, message, data.requestId }`;
  outside oRPC use `sendApiError`. Logs and `last_error` take `safeErrorMessage`, never a raw value.
- Auth: Better Auth in `server/auth/auth.ts`; `getActor` gives the session's actor. Never read user,
  session or account tables from a feature.
- Email and R2 deletes: `outboxMessageStatement` in the batch, then `deliverOutboxAfterCommit`.
- Audit: `auditEventStatement` in the same batch. Metadata never holds names or emails.
- Jobs: a task in `server/tasks/`, its cron in `server/scheduled-tasks.ts` and `wrangler.jsonc`, run through
  `runJob`. Every job must be safe to run twice.
- Tests: service tests on SQLite from the real migrations (`createTestDb`); one test per guard. Batch or
  guard SQL that may differ on D1 also runs on `createLocalD1Db`.

Details: [docs/architecture.md](../docs/architecture.md), [docs/security.md](../docs/security.md),
[docs/data-model.md](../docs/data-model.md).
