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
Worker middleware: request id, origin check, rate limit, security headers
   ↓
Better Auth: read session from cookie (or none for visitors)
   ↓
oRPC procedure: access check (default deny, named policy)
   ↓
oRPC procedure: validate input (Valibot)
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
| Procedure (`<feature>.procedures.ts`) | Which policy applies, input schema, one service call, HTTP-shaped errors | Hold rules or SQL |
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
server/       middleware, orpc, auth, features/<feature>, tasks, utils
docs/         this folder
test/         unit tests (docs test) and, later, Playwright flows
spikes/       standalone throwaway Workers that prove a risky idea (not part of the app)
```

Each backend feature folder has the same files; see [server/AGENTS.md](../server/AGENTS.md).

## Platform bindings

| Binding | What | Where it is set |
| --- | --- | --- |
| `DB` | D1 database | `wrangler.jsonc`, per environment |
| `BLOB` | R2 bucket (lesson PDFs, cached certificate PDFs) | `wrangler.jsonc`, per environment |

NuxtHub (`hub.db`, `hub.blob` in `nuxt.config.ts`) uses a local SQLite file and a local blob folder in
`.data/` during `pnpm dev`, and the bindings above in a Worker build. Build for one environment with
`CLOUDFLARE_ENV=staging` or `CLOUDFLARE_ENV=production`.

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
