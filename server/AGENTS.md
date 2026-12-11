# Server rules

- Feature folder files: `index.ts`, `*.procedures.ts`, `*.service.ts`, `*.repository.ts`,
  `*.rules.ts`, `*.mappers.ts`, `*.errors.ts`, `*.types.ts`, `tests/`.
- Tables: one file per feature in `server/db/schema/<feature>.ts`, re-exported by `index.ts` there. Import
  another feature's table only for a foreign key. A repository imports only its own feature's schema file
  (checked by `test/unit/architecture.test.ts`); other features' data goes through their service.
- Other features: import from their `index.ts` only.
- Procedures: name exactly one policy from `server/auth/policies.ts`, then call one service function.
  No rules, no SQL.
- Default deny. No wildcards. Unknown policy = internal error.
- Services: rules, version checks, build one db.batch with guards. Nothing about HTTP.
- Repositories: reads run, writes return statements. No rules.
- Rules files are pure and tested without a database.
- Mappers decide what leaves the server. Never send correct answers before a quiz or exam is submitted.
- Time: store UTC milliseconds. Day and week use Cambodia time (UTC+7) through `server/utils/time.ts` only.
- Errors: shared codes in `server/utils/errors.ts`, feature codes in `*.errors.ts`. 5xx carry no details,
  only the request id.
- Tests: service tests on SQLite built from the real migrations; one test per guard.

Details: [docs/architecture.md](../docs/architecture.md), [docs/security.md](../docs/security.md),
[docs/data-model.md](../docs/data-model.md).
