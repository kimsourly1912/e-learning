# 0080. Layer, contract and migration checks

Accepted on 2026-12-23.

Decided by: the owner, Dec 22, the plan's picks.

## Context

`AGENTS.md` marked these rules "Check: review": the one-way layers beyond schema imports, the server features' doors,
learner data scoped by the session's user id, `expectedVersion` on edits, limits on inputs and deploy-safe migrations.
Agents copy the code they see, so one wrong example spreads before a review finds it.

## Decision

Each rule gets a check whose message says how to fix it and where the rule is written.

- **Layers** (`test/unit/architecture.test.ts`), for the files in `server/features/<feature>/`:
  - `*.procedures.ts` imports its own services, errors and types, `#shared/contracts`, `#server/auth/actor`, four files of
    `#server/orpc/` and `#server/utils/errors`. This is a list of what is allowed: anything new is refused.
  - `*.service.ts` never imports `h3`, `@orpc/*`, `#server/http`, `#server/orpc`, `#server/db` or procedures.
  - `*.repository.ts` never imports a service, procedures or another feature.
  - `*.rules.ts` never imports a repository, a service, the database or another feature. A type counts too.
- **Doors** (`eslint.config.mjs`), the way [0071](0071-thin-pages-and-feature-folders.md) does it for the app: another
  feature only through `#server/features/<feature>`. The router may import `*.procedures`; `server/auth/instance.ts`,
  `server/routes/` and `server/tasks/` may import `outbox.senders`, which loads platform bindings. Tests, the local seed and
  the script of the M15 migration are left out.
- **Learner data** (same test): in the repositories that import a learner table, every exported function's options have a
  required `userId`. A new table with a `user_id` must be sorted into a list first.
- **Contracts** (`test/unit/contracts.test.ts`) walks the Valibot schemas of every procedure: `v.strictObject` only, a
  maximum on every string, list and file, and a required `expectedVersion` on every procedure whose name isn't a known read
  or a create. A new verb is an edit until somebody says otherwise.
- **Migrations** (`test/unit/migrations.test.ts`), after 0025: a dropped table or column, a rename or a table rebuild
  needs `-- safe: <why the live code no longer uses it>` right above it. A rebuild of `courses` is refused.
- **`../`**: lint also refuses it in `import()`, `import("...").Type` and Vitest's mocks, in `app/`, `server/` and
  `shared/`.

Exceptions are lists in the tests, each with its reason. An entry that nothing needs any more fails the test, so the lists
only hold what is true today.

## Alternatives

- **A dependency tool** (dependency-cruiser, eslint-plugin-boundaries): one more config language for four short rules.
- **A list of edit verbs** (update, delete, move...): a verb nobody thought of, such as "archive", would pass.
- **A rule in Valibot or oRPC at start:** the Worker would pay for it at every start.
- **`userId` in every function on a try** (`closeTryStatement` and the grading reads): the sweep closes tries of every
  learner, so it would pass the row's own user id back, which proves nothing.

## Consequences

- The tests read the code, they don't run it. They prove that a repository function asks for a `userId`, not that its
  `where` uses it or that the service passes the session's: the features' tests and review do that.
- A file with no layer in its name (`content-target.ts`, `*.mappers.ts`, `*.emails.ts`) has no layer rule.
- The door rule sees `import` and `export ... from`, like 0071's: a deep path in `import()` is left to review.
- Author content needs no list like this: `course-ownership.rpc.test.ts` calls every author procedure as another author
  and expects 404 and no write.
