# Server rules

- Feature folder files: `index.ts`, `*.procedures.ts`, `*.service.ts`, `*.repository.ts`,
  `*.rules.ts`, `*.mappers.ts`, `*.errors.ts`, `*.types.ts`, `tests/`. Only the files a feature needs. Check: review.
- Tables: one file per feature in `server/db/schema/<feature>.ts`, re-exported by `index.ts` there. Import
  another feature's table only for a foreign key. A repository imports only its own feature's schema file; other
  features' data goes through their service. Check: `test/unit/architecture.test.ts` (repositories); else review.
- Migrations, the drizzle-kit `courses` rebuild and undoing a bad deploy: [db/AGENTS.md](db/AGENTS.md). Check: `test/unit/migrations.test.ts`.
- Other features: import from their `index.ts` only. Check: `pnpm lint`.
- `server/middleware` and `server/plugins` run at every Worker start: load a feature or auth there with `await import()`
  inside the handler (0079). Check: `node scripts/check-worker-start.ts` in CI.
- Contracts (`shared/contracts/<feature>.ts`) hold input/output schemas and the one policy name:
  `contractBase.meta({ policy: "x.y" })`. Add the policy to `server/auth/policies.ts`.
  Check: `server/orpc/tests/rpc.test.ts`.
- Procedures call one service function. No rules, no SQL. Check: `test/unit/architecture.test.ts` (imports).
- Default deny. No wildcards. Unknown policy = internal error. The RPC handler enforces it.
  Check: `server/orpc/tests/rpc.test.ts`.
- Services: rules, version checks, one `runBatch` with `expectRows` guards. A guard failure throws
  `BatchGuardError`; map it to 409. Nothing about HTTP. `now` comes in as an option. Check: `test/unit/architecture.test.ts` (imports).
- Repositories: reads run, writes return statements. No rules. Check: `test/unit/architecture.test.ts` (imports, `userId`).
- Rules files are pure and tested without a database. Check: `test/unit/architecture.test.ts` (imports).
- Mappers decide what leaves the server. Never send correct answers before a quiz or exam is submitted.
  Check: `test/unit/answer-keys.test.ts` (repositories); else review.
- Time: store UTC milliseconds. Day and week use Cambodia time (UTC+7) through `server/utils/time.ts` only.
  Check: `server/utils/tests/time.test.ts` (the helpers); else review.
- Errors: shared codes in `server/utils/errors.ts`, feature codes in `*.errors.ts` via `appError`.
  5xx carry no details, only the request id. Every API error is
  `{ code, status, message, data: { requestId } }`; outside oRPC use `sendApiError`. Logs and `last_error` take
  `safeErrorMessage`, never a raw value. Check: `server/orpc/tests/rpc.test.ts`, `server/utils/tests/api-error.test.ts`,
  `server/utils/tests/log.test.ts`.
- Auth: Better Auth in `server/auth/auth.ts`; `getActor` gives the session's actor. Never read user,
  session or account tables from a feature. Check: `test/unit/architecture.test.ts` (repository imports); else review.
- Email and R2 deletes: `outboxMessageStatement` in the batch, then `deliverOutboxAfterCommit`. Check: review.
- Audit: `auditEventStatement` in the same batch. Metadata never holds names or emails. Check: review.
- Jobs: a task in `server/tasks/`, its cron in `server/scheduled-tasks.ts` and `wrangler.jsonc`, run through
  `runJob`. Every job must be safe to run twice. Check: `server/tests/scheduled-tasks.test.ts` (crons);
  that a new job is repeatable: its own test.
- A test that needs a signed-in user calls `signUpVerified` (`server/testing/auth.ts`): a sign-up alone makes no session
  and its password is ignored (0092), and `insertTestUser` makes an unverified one. e2e: `signUpVerified` in `test/e2e/author-helpers.ts`. Check: review.
- Tests: service tests on SQLite from the real migrations (`createTestDb`); one test per guard. Batch or
  guard SQL that may differ on D1 also runs on `createLocalD1Db`. Check: review.

Details: [docs/architecture.md](../docs/architecture.md), [docs/security.md](../docs/security.md),
[docs/data-model.md](../docs/data-model.md).
