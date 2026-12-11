# Architecture

The short, working version of the architecture. The reasoning is in
[tech-stack.md](tech-stack.md#architecture); decisions are in [decisions/](decisions/README.md).

## Mental model

One Cloudflare Worker serves everything. The browser gets either a server-rendered public page or the
learner/author SPA. Both call the same oRPC API. The API is a set of feature folders, and each feature follows
the same one-way chain down to D1.

## Request flow

```text
Browser
   ↓
Worker middleware: request id, security headers, origin check, rate limit
   ↓
Better Auth: read session from cookie into the actor (or a visitor)   [M3; M2 = always visitor]
   ↓
RPC handler: the procedure's named policy (default deny)
   ↓
oRPC procedure: validate input (Valibot schema from the contract)
   ↓
Service: business rules, version checks, build one batch
   ↓
Repository: SQL reads, write statements
   ↓
D1 (and R2 for files)
```

Access is checked before input validation, so a stranger learns nothing from validation errors.

## Who owns what

| Layer | Owns | Must not |
| --- | --- | --- |
| Middleware (`server/middleware`) | Request id, origin check, rate limits, headers | Know about features |
| Contract (`shared/contracts/<feature>.ts`) | Input and output schemas, and the one policy name (in meta) | Know the server |
| Procedure (`<feature>.procedures.ts`) | One service call per procedure, with values from the context (actor, db) | Hold rules or SQL |
| Service (`<feature>.service.ts`) | Use cases, rules, version checks, building the batch, calling other features through their `index.ts` | Know HTTP, write raw SQL |
| Repository (`<feature>.repository.ts`) | Drizzle queries; reads run, writes return statements | Hold rules, call other features |
| Rules (`<feature>.rules.ts`) | Pure functions: grading, streak math, week start | Touch the database |
| Mappers (`<feature>.mappers.ts`) | What leaves the server (no answers before submit) | Load data |
| Schema (`server/db/schema/<feature>.ts`) | Tables, constraints, indexes | Import another feature's table except to declare a foreign key |

The chain is one-way. A repository never imports a service. A feature never imports another feature's
repository; it uses that feature's `index.ts`.

Schemas: one file per feature in `server/db/schema/`, re-exported by `server/db/schema/index.ts`. A repository
reads and writes only its own feature's tables; another feature's data comes through that feature's service
([decision 0010](decisions/0010-table-schemas-in-server-db-schema.md)).

## Rendering

| Routes | Mode | Why |
| --- | --- | --- |
| Home, catalog, course page, `/verify/<id>`, legal pages | Server-rendered, cached briefly | Search engines, ads, fast first view |
| Lesson player, quiz, exam, profile, settings | SPA, no ads | Personal data, strict CSP |
| Author area | SPA | Only one user |

## Folder layout

```text
app/          Vue side (pages, features/<feature>, shared components, composables)
shared/       oRPC contracts and types used by both sides
server/       middleware, orpc, auth, db (schema, migrations), features/<feature>, tasks, plugins, utils,
              testing (server-test helpers only)
docs/         this folder
test/         unit tests (docs, architecture) and Playwright flows (test/e2e)
spikes/       standalone throwaway Workers that prove a risky idea (not part of the app)
```

Each backend feature folder has the same files; see [server/AGENTS.md](../server/AGENTS.md).

## Platform bindings

| Binding | What | Where it is set |
| --- | --- | --- |
| `DB` | D1 database | `wrangler.jsonc`, per environment |
| `BLOB` | R2 bucket (lesson PDFs, cached certificate PDFs) | `wrangler.jsonc`, per environment |
| `RATE_LIMIT_RPC` | Workers rate limiter for `/rpc/*` | `wrangler.jsonc`, per environment |
| `NUXT_PUBLIC_SITE_URL` | Public site URL (`runtimeConfig.public.siteUrl`), for absolute links like the verify URL | `wrangler.jsonc` vars, per environment |

NuxtHub (`hub.db`, `hub.blob` in `nuxt.config.ts`) uses a local SQLite file and a local blob folder in
`.data/` during `pnpm dev`, and the bindings above in a Worker build. Build for one environment with
`CLOUDFLARE_ENV=staging` or `CLOUDFLARE_ENV=production`.

## Environments and domains

| Environment | Worker | Site | D1 / R2 |
| --- | --- | --- | --- |
| Local | `pnpm dev` | `http://localhost:3000` | SQLite and files in `.data/` |
| Staging | `elearning-staging` | `https://staging.learn.angder.app` | `elearning-staging` / `elearning-staging-files` |
| Production | `elearning-production` | `https://learn.angder.app` | `elearning-production` / `elearning-production-files` (M14) |

The owner owns `angder.app` on Cloudflare (answered 2026-12-11). Staging's host is a Workers Custom Domain in
`wrangler.jsonc`: the first deploy creates its DNS record and its own certificate (Universal SSL covers only one
level below `angder.app`; a Custom Domain gets a certificate at any depth). Production's custom domain is added
with the production deploy in M14. Certificate verify URLs are `<siteUrl>/verify/<id>`.

Deploys: merging to main runs CI, then `.github/workflows/deploy-staging.yml` applies D1 migrations
(`wrangler d1 migrations apply`, tracked in `_hub_migrations` like NuxtHub) and deploys staging. Migrations run
before the new code, so each one must work with the code still live.

## Writes, jobs and the outbox

- **Batches:** repositories return statements; the service passes them to `runBatch` with `expectRows` guards,
  checked inside the batch ([decision 0012](decisions/0012-batch-guards-inside-sql.md)).
- **Jobs:** `server/scheduled-tasks.ts` maps crons (UTC) to Nitro tasks in `server/tasks/`; `wrangler.jsonc` lists
  the same crons (a test keeps them equal). Each task runs through `runJob` (`server/features/jobs`), which
  locks the job and skips a run key that already succeeded.
- **Outbox:** a write that must email or delete an R2 file adds `outboxMessageStatement` to its batch, then calls
  `deliverOutboxAfterCommit` (`server/orpc/outbox.ts`). The `outbox:deliver` task retries every 5 minutes.
  Under `nuxt dev`, emails print to the console; elsewhere, sending fails until M3 adds the email provider.

## Code style

Functions only, no classes (errors are made with factory functions). A function with more than one input takes
one named options interface and destructures it in the body.

```ts
import type { Db } from "#server/utils/db";

export interface StartExamTryOptions {
  db: Db;
  userId: string;
  examId: string;
  now: Date;
}

export async function startExamTry(options: StartExamTryOptions) {
  const { db, userId, examId, now } = options;
  // load exam, check tries left, pick questions, build batch
}
```
