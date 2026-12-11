# 0010: Table schemas live in server/db/schema, one file per feature

Status: accepted (2026-12-11, decided by the owner). Supersedes the per-feature `<feature>.schema.ts` layout in
[tech-stack.md](../tech-stack.md#folder-structure).

## Context

The stack doc put each feature's tables in `server/features/<feature>/<feature>.schema.ts` and said a feature never
imports another feature's schema. Foreign keys break that rule (for example `certificates.course_id -> courses.id`
needs the `courses` table). NuxtHub also looks for schema in `server/db/schema/*.ts` by default.

## Decision

- All table definitions live in `server/db/schema/<feature>.ts`, one file per feature (e.g. `courses.ts`,
  `certificates.ts`).
- A schema file may import another feature's table **only to declare a foreign key**.
- A feature's repository reads and writes only its own feature's tables, imported from its own schema file.
  Data owned by another feature goes through that feature's service, via its `index.ts`.
- `server/db/schema/index.ts` re-exports every schema file, for Drizzle, migrations and server tests.
- `test/unit/architecture.test.ts` fails if a repository imports another feature's schema file or the index.

## Alternatives

- Schema in each feature folder plus NuxtHub's `hub:db:schema:extend` hook: keeps files together, but foreign keys
  still cross features and the hook is extra wiring.
- One big schema file: simplest, but it grows without limit and hides ownership.

## Consequences

- One file per feature scales by adding files; ownership stays visible by file name.
- NuxtHub picks the files up with no hook, and `nuxt db generate` writes migrations to `server/db/migrations/`.
  NuxtHub globs `server/db/schema/*.ts` on its own, so `index.ts` exists for code outside NuxtHub (tests, tooling).
  Re-exporting the same tables from two paths is safe in ES modules.
- A cross-feature join is not allowed in a repository. If a read needs data from two features, the service
  combines two calls. If that is ever too slow, record a new decision rather than bending the rule.
