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
Worker middleware: request id, security headers, origin check,
                   actor (Better Auth session from the cookie, or a visitor), rate limit
   ↓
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
| Home, catalog, course page, public lesson pages (`/courses/<course id>/<lesson id>`, 0083), `/docs`, `/verify/<id>`, legal pages | Server-rendered, cached briefly | Search engines, ads, fast first view |
| Lesson player and exam (`/learn/**`), `/my-learning`, settings, leaderboard, sign-in pages | SPA, no ads | Personal data, strict CSP |
| Author and admin areas (`/author/**`, `/admin/**`) | SPA | Personal data, no search results |

## Folder layout

```text
app/          Vue side (pages, features/<feature>, shared components, composables)
              features/<feature>/: components, composables, schemas, utils, tests, index.ts (decision 0071)
shared/       oRPC contracts and types used by both sides
server/       middleware, orpc, auth, db (schema, migrations), features/<feature>, tasks, plugins, utils,
              testing (server-test helpers only)
docs/         this folder
test/         unit tests (docs, architecture) and Playwright flows (test/e2e)
```

Each backend feature folder has the same files; see [server/AGENTS.md](../server/AGENTS.md).

## Platform bindings

| Binding | What | Where it is set |
| --- | --- | --- |
| `DB` | D1 database | `wrangler.jsonc`, per environment |
| `BLOB` | Private R2 bucket: course covers, lesson PDFs, lesson images, cached certificate PDFs. Reached through the `FileStore` in the RPC context (`server/utils/blob-file-store.ts`; tests use `server/testing/files.ts`) | `wrangler.jsonc`, per environment |
| `RATE_LIMIT_RPC` | Workers rate limiter for `/rpc/*` (per user or IP) | `wrangler.jsonc`, per environment |
| `RATE_LIMIT_AUTH` | Workers rate limiter for password and email auth endpoints (per IP) | `wrangler.jsonc`, per environment |
| `RATE_LIMIT_AUTH_OTHER`, `RATE_LIMIT_ACCOUNT` | Workers rate limiters for every other auth POST (per IP) and for password sign-ins (per account) | `wrangler.jsonc`, per environment |
| `EMAIL` | Cloudflare Email Sending (`send_email`), account emails ([decision 0014](decisions/0014-cloudflare-email-sending.md)) | `wrangler.jsonc`, per environment |
| `NUXT_PUBLIC_TURNSTILE_SITE_KEY`, `NUXT_EMAIL_FROM` | Turnstile widget key, email sender address | `wrangler.jsonc` vars |
| `NUXT_BETTER_AUTH_SECRET`, `NUXT_GOOGLE_CLIENT_ID`, `NUXT_GOOGLE_CLIENT_SECRET`, `NUXT_TURNSTILE_SECRET_KEY` | Auth secrets | Worker secrets (never in the repo) |
| `NUXT_PEXELS_API_KEY` | Optional: the author's free photo search ([decision 0062](decisions/0062-free-photos-from-pexels.md)). Unset, the search says it isn't set up | Worker secret (never in the repo) |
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
  Under `nuxt dev`, emails print to the console; elsewhere they go through the `EMAIL` binding. Better Auth's
  emails (choose a password, password reset, "You already have an account") use the same outbox through `queueAccountEmail` (at most 5 a day to one address), sent after the auth response.
- **Worker entry:** `server/worker-entry.ts` is Nitro's own entry with the body size check in front ([decision 0090](decisions/0090-one-front-door.md)).

## Auth

Better Auth runs at `/api/auth/*` (`server/routes/api/auth/[...].ts`), configured in `server/auth/auth.ts`
([decision 0013](decisions/0013-better-auth-direct-with-absolute-session-limit.md)). Its user-created hook
makes the profile row (`ensureProfile`); a profile read re-makes it if the hook failed. Features never read
the `user`, `session` or `account` tables; they get the actor.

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
