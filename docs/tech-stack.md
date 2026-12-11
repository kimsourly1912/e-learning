# E-learning web app: tech stack and architecture

Copied from the Claude Doc on Dec 11, 2026. This file is now the copy agents read.

## Summary

Recommendation: build v1 as one Nuxt 4 full-stack app on one Cloudflare Worker, with the same shape as nuk-cafe-admin: Nitro server, oRPC API contract, Better Auth, Drizzle on D1, R2 for files, Valibot, Nuxt UI, Vitest and pnpm.

- **No new infrastructure is needed for the hard parts.** Exam deadlines, streaks and the weekly leaderboard are rows and timestamps in D1. Scheduled work runs as Nitro tasks on Cloudflare Cron Triggers. The certificate PDF is made on demand in the Worker.
- **Plan on Workers Paid ($5 a month).** The Free plan allows 10 ms of CPU per request, which is too little for server rendering and PDF generation ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)).
- **Keep the patterns, drop the cafe parts.** Multi-tenancy, branches, payments, Telegram, the AI assistant and the 3D studio stay behind. Tenant scoping becomes user scoping.
- **Keep the agent docs much smaller.** nuk-cafe-admin's routing idea works well, but its `docs/decisions.md` is 930 KB and `docs/progress.md` is 565 KB. The new repo uses one short file per decision and no growing work log.

Source: nuk-cafe-admin at commit `20a9c88` (Dec 11, 2026), read only. Product rules come from the doc "E-learning web app: v1 spec". This doc does not cover the data model or the build plan.

## What I found in nuk-cafe-admin

### Stack

| Area | What the repo uses |
| --- | --- |
| App | Nuxt 4.7, Vue 3.5, one full-stack app |
| Hosting | One Cloudflare Worker, `cloudflare_module` preset, separate staging and production configs |
| Platform bindings | NuxtHub 0.10.8 for D1 (database), R2 (files) and KV (cache) |
| Database access | Drizzle ORM 0.45, migrations applied with `wrangler d1 migrations apply` |
| Auth | Better Auth 1.7 through `@nuxtjs/better-auth`, Google sign-in, two-factor, access control statements |
| API | oRPC 1.16: contract in `shared/contracts/*.ts`, one `<feature>.procedures.ts` per feature |
| Validation | Valibot |
| UI | Nuxt UI 4, Tailwind 4 |
| Tests | Vitest 5 with projects (unit, server, nuxt, e2e), server tests on SQLite built from the real migrations (nuk-cafe-admin's setup; this repo's is in the table below) |
| Tooling | pnpm 12, Node 24, TypeScript 6, ESLint 10, vue-tsc, Wrangler 4 |
| Other | `uqr` for QR codes, Workers rate-limit bindings, Turnstile, Cloudflare Email Sending, strict CSP headers per route |

### Architecture pattern

- **One Worker, two kinds of pages.** Public pages render on the server. The admin area is a SPA, set with `routeRules`.
- **Feature folders.** Each feature lives in `server/features/<feature>/` with `index.ts` as its only public door. Features talk to each other through that door only.
- **One-way chain.** contract → procedure → service → repository → schema. Procedures check access, then call one service function. Services hold the rules. Repositories hold the SQL.
- **Atomic writes.** Repositories return statements. The service puts them in one `db.batch` with guards (like "exactly one row changed") and an audit row.
- **Safe edits.** Every edit sends the row's version. A stale version gets 409.
- **Safe retries.** Money and points writes carry an idempotency key.
- **Jobs.** Nitro tasks run on Cloudflare cron (UTC). A shared `runJob` records each run in `job_runs` so a run is safe to repeat.
- **Access first.** Procedure middleware checks the session and permission before input validation, so a stranger learns nothing from validation errors.

### AI agent docs

- **`CLAUDE.md`** is a tiny wrapper that loads `@AGENTS.md`, so Claude and Codex share one rule file.
- **`AGENTS.md`** stays under 8 KiB. It has the essential rules, a "load context for the task" table that maps task type to the docs to read, the verification commands, and what docs to update after a change.
- **`docs/`** is split by authority: guides (how to work), reference (contracts and patterns), server (architecture, security, data model), plans, decisions, progress, open questions and known limits.
- **`docs/feature-standard.md`** is a planning template with a worked example (Categories).
- **`test/unit/docs.test.ts`** checks links, anchors, the decision index and file paths, and type-checks code blocks marked `ts check`.
- **`.claude/`** has three subagents (two cheap read-only scanners, one debugger) and numbered commands for dependency upgrades, with a handoff file so work can resume in a new session.

### What did not work well

- `docs/decisions.md` is 930 KB and `docs/progress.md` is 565 KB. The whole `docs/` folder is about 3.4 MB. An agent can't read these whole, so the repo needs extra rules on how to read them in pieces.
- `AGENTS.md` says "no nested instruction files", so every task starts from the same root routing table. Your preference is a short `AGENTS.md` per module, which loads only the rules for the folder being edited.

## Recommended tech stack

| Area | Choice | Same as nuk-cafe-admin? |
| --- | --- | --- |
| App | Nuxt 4 full-stack (Vue 3, Nitro server) | Yes |
| Hosting | One Cloudflare Worker, Workers Paid plan | Yes |
| Database | Cloudflare D1 with Drizzle ORM and Drizzle migrations | Yes |
| Files | Cloudflare R2 (lesson PDFs, cached certificate PDFs) | Yes |
| Cache | Workers KV only if a real need shows up (start without it) | Changed: optional |
| Auth | Better Auth 1.7 used directly (no Nuxt module), Google + email/password, email verification ([decision 0013](decisions/0013-better-auth-direct-with-absolute-session-limit.md)) | Yes, different settings |
| API contract | oRPC contract in `shared/contracts`, Valibot schemas | Yes |
| UI | Nuxt UI 4 + Tailwind 4 | Yes |
| Video | YouTube IFrame Player API and Vimeo Player SDK in the browser | New |
| Certificate PDF | `pdf-lib` in the Worker + `uqr` for the QR code | New (uqr reused) |
| Email | Cloudflare Email Sending, `send_email` binding ([decision 0014](decisions/0014-cloudflare-email-sending.md)) | Chosen in M3 |
| Scheduled jobs | Nitro tasks on Cloudflare Cron Triggers, `runJob` with a job log | Yes |
| Abuse protection | Workers rate-limit bindings, Turnstile on sign-up and password reset | Yes |
| Tests | Vitest 5 with four projects (`vitest.config.ts`): `unit` (docs, architecture, shared helpers), `server` (rules, services on SQLite from migrations, local D1), `nuxt` (components with `@nuxt/test-utils` and happy-dom), `spike`. Playwright with `@nuxt/test-utils/playwright` for end-to-end flows on the built Worker (`nuxt.host` points the fixtures at `wrangler dev`, because Nuxt's own test server runs the Node build) | Yes |
| Tooling | pnpm, TypeScript strict, ESLint, vue-tsc, Wrangler | Yes |

### Decision 1: one Nuxt full-stack app, not a separate Hono API

Recommendation: one Nuxt 4 app whose Nitro server is the API, deployed as one Worker.

Why:

- One deploy, one set of bindings, one auth setup. A single author with \~5,000 learners does not need two services.
- Public pages (catalog, course page, certificate verify page) need server rendering for search engines and ads. Nuxt does this in the same app.
- nuk-cafe-admin already proves this shape, so the patterns, tests and agent docs carry over.

Tradeoff:

- The API is tied to the Nuxt server. Moving it out later means moving the `server/features` folders, though the oRPC contract stays the same.

Use a separate Hono API instead when: a mobile app or outside partners need the API, or the API must scale and deploy apart from the website.

### Decision 2: Workers Paid, not Free

Recommendation: plan on the Workers Paid plan from launch ($5 a month minimum).

Why:

- Free allows 10 ms of CPU per request. Server rendering a Nuxt page or building a PDF can go past that. Paid allows 30 seconds by default.
- D1 Free allows 100,000 rows written per day. Heartbeats from 5,000 learners can reach that on a busy day. D1 on Paid includes 50 million writes a month.

Tradeoff:

- A fixed cost before ad income starts.

Use Free instead when: you are still building and only you use the app.

### Decision 3: certificate PDF made in the Worker with pdf-lib

Recommendation: build the PDF on demand with `pdf-lib` from the stored, unchanging certificate record. Cache the file in R2 after the first download.

Why:

- The certificate record never changes, so the PDF is always the same and can be rebuilt any time.
- No extra service or headless browser. `uqr` (already in nuk-cafe-admin) makes the QR matrix, which pdf-lib draws as squares.

Tradeoff:

- The layout is drawn in code (text positions, fonts), not in HTML and CSS. Design changes take more work.
- Not yet tested on Workers. A short spike should confirm it runs within CPU and bundle limits with an embedded font.

Use Cloudflare Browser Run (HTML to PDF) instead when: you want to design the certificate in HTML and CSS, or the pdf-lib spike fails. It costs browser time and adds a binding.

### Decision 4: no Durable Objects, no queues in v1

Recommendation: keep all state in D1 and use cron for the few timed jobs.

Why:

- Exam deadlines, streaks and weekly scores are rows with timestamps. The server checks them on each request. Nothing needs a live process or a websocket.
- Fewer moving parts is easier for you and for agents to follow.

Tradeoff:

- An exam that runs out of time is closed when someone next touches it or when the cron sweep runs, not at the exact second. The result is the same because grading uses the stored deadline.

Use Durable Objects instead when: you add live features, like a live class quiz with many people answering at once.

### Decision 5: Better Auth sessions, set to your auth rules

Recommendation: keep Better Auth with server-side sessions in the database and HttpOnly, Secure cookies. Set a short idle timeout and an absolute lifetime instead of nuk-cafe-admin's 90-day session.

Why:

- A server-side session can be revoked at once, which covers what rotating refresh tokens protect against.
- Building your own access token + rotating refresh token flow next to Better Auth means two auth systems.

Tradeoff:

- This is not the access-token-plus-refresh-token design in your standard. Every request reads the session (Better Auth can cache it in a signed cookie for a short time).

Use access + refresh tokens instead when: you add a mobile app or another client that can't use cookies. **Decided Dec 11, 2026:** you chose Better Auth sessions stored in the database.

## Stack check against the hard parts of the spec

### Server-side exam timing

- **Problem:** the browser timer can be paused or changed, and a learner can close the tab to dodge a failed try.
- **Design:** when a try starts, the server stores `startedAt` and `deadlineAt = startedAt + questions × 60 s`, picks the 20 questions and saves them on the try. Each saved answer is accepted only if it arrives before `deadlineAt + 30 s` grace. Submit grades only saved answers.
- **Abandoned tries:** any read of the try after the deadline closes and grades it first (lazy close). A cron sweep every 5 minutes closes the rest, so the "3 tries then 24 hours" count is right even if the learner never comes back.
- **One open try:** a partial unique index on (user, exam) where status is open. The database refuses a second open try even if two requests race.
- **Answers never sent early:** the question payload for a try has no correct answers. A separate mapper builds it, and a test checks the output has no answer fields.
- **Fits the stack:** yes, D1 and cron only.

### YouTube and Vimeo progress tracking

- **Problem:** watch progress comes from the browser, so it can be faked.
- **Design:** the player API reports the current position every 15 to 30 seconds. The server stores the highest position reached, but caps each increase by the real time passed since the last heartbeat (plus a small margin). Skipping ahead does not count as watching. At 90% the lesson is done.
- **Risk is low by design:** video progress only marks the lesson done and gives 5 points. The certificate also needs a server-graded exam, so faked watching can't earn a certificate alone.
- **Write cost:** a heartbeat is one row update. 5,000 learners watching 30 minutes a day at one beat per 20 seconds is about 450,000 writes a day at the very top end, well inside D1 Paid. I'll check the real number after launch and lower the beat rate if needed.
- **Fits the stack:** yes. The YouTube IFrame API and Vimeo Player SDK run in the browser, so the CSP must allow those two origins.

### Certificate PDF

- **Design:** when the learner meets all rules, the server writes one certificate row in the same batch as the exam result: id, full name, course title, date. It never changes. The verify page reads that row. The PDF is built from it on request (Decision 3).
- **QR:** points to the public verify page, `/verify/<certificate id>`. The id is random and long, so it can't be guessed.
- **Deleted account:** the row is deleted, so the verify page returns "not found". Any cached PDF in R2 is deleted in the same job.
- **Fits the stack:** yes, with a spike to confirm pdf-lib on Workers.

### Weekly leaderboard reset

- **Problem:** a reset job that wipes scores at midnight is risky. If it fails or runs twice, the board is wrong.
- **Design:** no wipe. Every point award writes a ledger row with its Cambodia week start (Monday 00:00 UTC+7). In the same batch it adds the points to a weekly total keyed by (user, week). The weekly board reads the current week's key, so a new week starts empty by itself.
- **Cron's only job:** at Monday 00:00 Cambodia (Sunday 17:00 UTC, cron `0 17 * * 0`, Cambodia has no daylight saving), save last week's top 3 and give the "weekly top 10" badges. It runs through `runJob`, so a second run changes nothing.
- **Ties:** the total row keeps the time it last reached its value, so "first to reach ranks higher" is a plain sort.
- **Fits the stack:** yes.

### Streaks and points

- **Design:** points go through one function in the points feature. It inserts a ledger row with a unique key (user, reason, item), so the same lesson can't pay twice even on a retry. Streak days are worked out from the Cambodia date of real learning actions, in the same batch.
- **Fits the stack:** yes.

### Scheduled jobs

| Job | When (UTC) | What it does |
| --- | --- | --- |
| Close expired exam tries | Every 5 minutes | Grades and closes tries past deadline + grace |
| Weekly leaderboard snapshot | Sunday 17:00 | Saves last week's top 3, awards top 10 badges |
| Clean up | Daily | Deletes expired sessions, old verification tokens, stale R2 cache |

All jobs are Nitro tasks run by Cloudflare Cron Triggers, as in nuk-cafe-admin.

### File storage for lesson PDFs

- **Design:** PDFs go in a private R2 bucket. The learner's browser asks the server for a document. The server checks the session and streams the file from R2, or returns a short-lived signed URL. Either way there is no public bucket link.
- **Fits the stack:** yes. Streaming through the Worker is simplest. Signed URLs (with `aws4fetch`, already in nuk-cafe-admin) are better if PDFs get large.

### Ads

- AdSense loads scripts and frames from Google, so public pages need a looser CSP than nuk-cafe-admin uses. Player, quiz and exam pages keep the strict CSP and show no ads.
- The EU/UK/CH consent check from the spec still applies before launch.

## Architecture

### Mental model

One Worker serves everything. The browser gets either a server-rendered public page or the learner/author SPA. Both call the same API. The API is a set of feature folders, and each feature follows the same one-way chain down to D1.

### Request flow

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

### Who owns what

| Layer | Owns | Must not |
| --- | --- | --- |
| Middleware (`server/middleware`) | Request id, origin check, rate limits, headers | Know about features |
| Procedure (`<feature>.procedures.ts`) | Which policy applies, input schema, one service call, HTTP-shaped errors | Hold rules or SQL |
| Service (`<feature>.service.ts`) | Use cases, rules, version checks, building the batch, calling other features through their `index.ts` | Know HTTP, write raw SQL |
| Repository (`<feature>.repository.ts`) | Drizzle queries; reads run, writes return statements | Hold rules, call other features |
| Rules (`<feature>.rules.ts`) | Pure functions: grading, streak math, week start | Touch the database |
| Schema (`<feature>.schema.ts`) | Tables, constraints, indexes | Anything else |

The chain is one-way. A repository never imports a service. A feature never imports another feature's repository or schema.

### Access policies

Roles are Visitor, Learner and Author. Each procedure names exactly one policy from one central file, for example `lesson.readDocument` or `course.publish`.

- **Default deny:** a procedure with no policy is refused. A test lists every procedure and fails if one has no policy.
- **Exact match:** no wildcards like `course.*`.
- **Server only:** the client never sends a policy or role. The role comes from the session.
- **Unknown policy:** a typo is an internal error, not a quiet allow.
- **Ownership:** every learner query is scoped by the session's `userId`. The client never sends its own user id.

The single author role is a flag on the user row, set by hand in the database. There is no "become author" screen.

### Safe writes

- **One batch per use case:** the service collects statements from repositories and runs one `db.batch`. Either all of it happens or none of it does.
- **Versions on edits:** author edits (course, lesson, question) send the version they loaded. A stale version gets 409, never last-write-wins.
- **Idempotent points:** every points award has a unique key in the database, so a retry can't pay twice.
- **Database constraints last:** unique indexes and foreign keys stop bad data even if a service has a bug.

### Rendering

| Routes | Mode | Why |
| --- | --- | --- |
| Home, catalog, course page, `/verify/<id>`, legal pages | Server-rendered, cached briefly | Search engines, ads, fast first view |
| Lesson player, quiz, exam, profile, settings | SPA, no ads | Personal data, strict CSP |
| Author area | SPA | Only one user |

### Code style

Functions only, no classes. A function with more than one input takes one named options interface and destructures it in the body.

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

## Folder structure

```text
elearning/
  AGENTS.md                 root rules + task routing (short)
  CLAUDE.md                 @AGENTS.md wrapper
  nuxt.config.ts
  wrangler.jsonc            D1, R2, cron, rate limits, per environment
  drizzle/                  migrations (generated, reviewed by hand)
  app/                      Vue side
    AGENTS.md               frontend rules only
    pages/
      index.vue, courses/, verify/[id].vue      server-rendered
      learn/, exam/, me/                        learner SPA
      author/                                   author SPA
    features/<feature>/     components + composables per feature, public index.ts
    components/             shared UI only
    composables/            useApiQuery, useApiMutation
  shared/
    contracts/              oRPC contracts, one file per feature
    types/                  types used by both sides
  server/
    AGENTS.md               backend rules only
    middleware/             request-id, origin-check, rate-limit
    orpc/                   router, base procedure, policy middleware
    auth/                   Better Auth setup, policies.ts (all policies)
    features/
      courses/              courses, sections, lessons (author + catalog)
      progress/             video heartbeats, document complete, course progress
      quizzes/              lesson quizzes, grading rules
      exams/                exam pool, tries, deadlines
      certificates/         issue, verify, PDF
      points/               ledger, streaks, badges, weekly totals
      leaderboard/          weekly + all-time boards, snapshots
      profiles/             nickname, avatar, full name, account deletion
      documents/            lesson PDFs in R2
    tasks/                  Nitro tasks (cron jobs)
    utils/                  db, batch, errors, time (Cambodia week), jobs
  docs/
    README.md               index of docs and when to read each
    architecture.md
    security.md
    data-model.md
    feature-standard.md
    verification.md
    decisions/              one short file per decision (ADR)
    open-questions.md
    current-state.md        short, rewritten, not appended
  test/
    e2e/                    a few Playwright flows
    unit/docs.test.ts       checks links and paths in docs
  .claude/
    agents/                 small read-only helpers
    commands/               repeatable workflows
```

Each backend feature folder has the same files:

```text
server/features/exams/
  index.ts                  the only door other features may use
  AGENTS.md                 only if this feature has rules worth repeating (exams does)
  exams.procedures.ts
  exams.service.ts
  exams.repository.ts
  exams.schema.ts
  exams.rules.ts            pure: deadline, grading, tries left
  exams.mappers.ts          safe output (no correct answers)
  exams.errors.ts
  exams.types.ts
  tests/
    exams.service.test.ts
    exams.rules.test.ts
```

A feature-level `AGENTS.md` is added only where the feature has traps an agent would miss: exams, points, certificates and progress. Small features don't need one.

## What is reused from nuk-cafe-admin and what changes

### Reuse as is (copy the pattern, rewrite the code for this app)

- **Feature folders** with `index.ts` as the public door, and the file names per feature.
- **oRPC contract** in `shared/contracts`, access checked before input validation.
- **Atomic writes:** repositories return statements, the service runs one `db.batch` with guards.
- **Versions and 409** on every edit.
- **Idempotency** for points awards (unique key in the database).
- **Jobs:** `SCHEDULED_TASKS` map (cron to Nitro task), `runJob` with a `job_runs` log, every job safe to run twice.
- **Middleware in numbered files** so the order is clear: `00.request-id`, `10.origin-check`, `20.rate-limit`.
- **Error shape:** one list of shared error codes (`VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`, `EMAIL_NOT_VERIFIED`, `NOT_FOUND`, `VERSION_CONFLICT`, `INVALID_STATE`, `RATE_LIMITED`, `INTERNAL` and a few more), each feature adds its own in `*.errors.ts`. 5xx responses never carry details, only the request id; the cause goes to the log.
- **Mail through an outbox:** email is saved first and sent after the write commits, with retries. In dev, mail prints to the console. In production, a missing binding throws, so one-time links never end up in logs.
- **Server tests on SQLite** built from the real migrations, plus pure rules tests.
- **Security headers and CSP per route**, rate-limit bindings, Turnstile.
- **Separate staging and production** Workers with separate D1 and R2.
- **CI:** lint, typecheck, `pnpm audit --audit-level high`, unit tests, then end-to-end tests split in shards. The workflow token is read-only, actions are pinned by commit, merging to main deploys staging, and production needs a reviewer's approval.
- **Ops:** a nightly backup Worker that exports D1, encrypts it and stores it in a separate R2 bucket; a watchdog Worker that checks the site every minute; a GitHub scheduled check from outside Cloudflare. For v1 the backup matters most, because certificates must survive. The watchdog can wait.
- **Docs test** that checks links and paths in docs.
- **Dependency upgrade workflow** in `.claude/commands` with cheap scanner subagents and a handoff file.

### Change

| Area | nuk-cafe-admin | E-learning | Why |
| --- | --- | --- | --- |
| Tenancy | Many cafes, `tenant_id` on rows, Better Auth organizations, branches | One site, no tenants. Learner rows scoped by `userId` | One author, public learners |
| Roles | Platform, tenant and branch roles with many permissions | Visitor, Learner, Author, with a short list of named policies | Much smaller surface |
| Sessions | 90-day sessions refreshed daily | Short idle timeout and absolute lifetime (Decision 5) | Your auth standard |
| Sign-in | Google, two-factor, email verification off | Google + email/password, email verification required for points, leaderboard and certificate | Spec |
| Function style | Positional parameters, e.g. `(db, tenantId, id)`; a few classes for errors and helpers | One options interface per function, no classes (errors made with factory functions) | Your code style rule |
| Agent instructions | One root `AGENTS.md`, nested instruction files not allowed | Short root `AGENTS.md` plus scoped `AGENTS.md` in `app/`, `server/` and risky features | Fewer tokens per task |
| Decisions log | One 930 KB `decisions.md` plus an index | One short file per decision in `docs/decisions/` | Agents can read one decision at a time |
| Progress log | 565 KB `progress.md` | A short `current-state.md` that is rewritten, plus git history | A growing log costs tokens and goes stale |
| CSP | Strict everywhere | Looser on public pages for AdSense, strict on learning pages | Ads are the revenue plan |
| Cache | KV used | Not used at first | Nothing needs it yet |

### Leave behind

Telegram, Bakong payments, the AI assistant, marketing tools, table QR codes, cafe pages, the 3D studio and the multi-tenant claim and connect flows. None of them is in the v1 spec.

## AI agent docs for the new repo

### Principles

- **Load little, load the right thing.** The root file is short. Folder rules load only when the agent works in that folder.
- **One fact, one place.** A rule lives in one file. Other files link to it.
- **Readable by hand.** Every doc is plain steps a person can follow when AI usage runs out.
- **Nothing grows forever.** No append-only logs. Decisions are one small file each. Current state is rewritten.
- **Checked by a test.** Broken links and paths fail CI.

### The files

| File | Holds | Size target |
| --- | --- | --- |
| `CLAUDE.md` | `@AGENTS.md` and nothing else | 1 line |
| `AGENTS.md` | Essential rules, task routing table, verify commands, done checklist | Under 6 KiB |
| `app/AGENTS.md` | Frontend rules: pages, data fetching, forms, no ads on learning pages | Under 3 KiB |
| `server/AGENTS.md` | Backend rules: chain, policies, batches, versions, errors, time zone | Under 4 KiB |
| `server/features/<risky>/AGENTS.md` | Traps of exams, points, certificates, progress | Under 2 KiB each |
| `docs/README.md` | Index: every doc with one line on when to read it | Short |
| `docs/architecture.md` | Request flow, layers, who owns what, rendering | Medium |
| `docs/security.md` | Auth settings, policies, CSP, rate limits, data deletion | Medium |
| `docs/data-model.md` | Tables and constraints (next task fills it) | Medium |
| `docs/feature-standard.md` | How to plan and build a feature, with one worked example | Medium |
| `docs/verification.md` | Commands, what each test layer covers, how to prove a guard works | Short |
| `docs/decisions/NNNN-title.md` | One decision: Context, Decision, Alternatives, Consequences | Under 1 page each |
| `docs/open-questions.md` | Questions waiting on you, never guessed by an agent | Short |
| `docs/current-state.md` | What is built, what is next, known gaps. Rewritten each step | Under 1 page |
| `.claude/agents/` | `scanner` (cheap model, read only), `reviewer` (read only) | Small |
| `.claude/commands/` | `new-feature`, `upgrade-deps`, `resume` | Small |
| `.mcp.json` | Browser devtools MCP locked to localhost, as in nuk-cafe-admin | Small |
| `test/unit/docs.test.ts` | Checks links, anchors, file paths and the decisions folder | Code |

### Draft: CLAUDE.md

```md
@AGENTS.md
```

### Draft: AGENTS.md (root)

```md
# E-learning: agent rules

Shared rules for Claude Code and Codex. Folder rules in app/AGENTS.md and
server/AGENTS.md load when you work there. Read docs only when the table says so.

## Essential rules
- Security first. The server decides every rule. Never trust ids, roles or
  scores sent by the client.
- Don't guess. If the spec or docs don't answer it, add it to
  docs/open-questions.md and ask.
- Functions only, no classes. More than one input: one options interface,
  destructured in the body.
- One-way chain: procedure -> service -> repository -> schema.
- Every learner query is scoped by the session userId.
- Every edit sends its version; stale gets 409.
- Writes for one use case run in one db.batch.
- Check library APIs against the installed version's docs, not memory.
- Imports use #server, #shared and ./ only. Never ../.

## Load context for the task
| Task | Read |
|---|---|
| New feature | docs/feature-standard.md, docs/architecture.md |
| Auth, roles, policies | docs/security.md |
| Tables, migrations | docs/data-model.md |
| Exams, points, certificates, progress | that feature's AGENTS.md |
| A past choice | docs/decisions/ (search titles first) |
| Tests | docs/verification.md |

## Verify
pnpm lint && pnpm typecheck && pnpm test:unit
UI change: pnpm test:e2e for the touched flow.
A guard is proven only when removing it makes a test fail.

## When done
- Update docs/current-state.md (rewrite, don't append).
- New decision: add docs/decisions/NNNN-title.md.
- One step per branch and pull request. Never merge.
```

### Draft: server/AGENTS.md

```md
# Server rules

- Feature folder files: index.ts, *.procedures.ts, *.service.ts,
  *.repository.ts, *.schema.ts, *.rules.ts, *.mappers.ts, *.errors.ts,
  *.types.ts, tests/.
- Other features: import from their index.ts only.
- Procedures: name exactly one policy from server/auth/policies.ts, then
  call one service function. No rules, no SQL.
- Default deny. No wildcards. Unknown policy = internal error.
- Services: rules, version checks, build one db.batch with guards.
  Nothing about HTTP.
- Repositories: reads run, writes return statements. No rules.
- Rules files are pure and tested without a database.
- Mappers decide what leaves the server. Never send correct answers
  before a quiz or exam is submitted.
- Time: store UTC. Day and week use Cambodia time (UTC+7) through
  server/utils/time.ts only.
- Errors: shared codes in server/utils/errors.ts, feature codes in
  *.errors.ts. 5xx carry no details.
- Tests: service tests on SQLite from migrations; one test per guard.
```

### Draft: server/features/exams/AGENTS.md

```md
# Exams: traps

- Deadline is stored when the try starts. Grade only answers saved before
  deadline + 30 s grace. Never trust a client timer.
- Questions are fixed at start. Choices are shuffled per try.
- One open try per learner per exam (partial unique index).
- 3 tries, then 24 h wait. A try that passed its deadline counts.
- No retake after a pass.
- Close expired tries on read and in the cron sweep; both must be safe
  to run twice.
- Learner output goes through exams.mappers.ts: no answers, no pool size.
- Passing the exam may issue the certificate: call
  certificates' index.ts inside the same batch.
```

### Draft: decision file

```md
# 0001: One Nuxt full-stack Worker

Status: accepted (2026-12-11)

## Context
One author, about 5,000 learners, public pages need SEO and ads.

## Decision
One Nuxt 4 app, Nitro server as the API, one Cloudflare Worker.

## Alternatives
Separate Hono API + Nuxt front end: more deploys for no current need.

## Consequences
The API moves out only if a mobile app or partners need it. The oRPC
contract stays the same if it does.
```

The five decisions in this doc become the first five decision files.

## Risks and things to verify

### Decided (Dec 11, 2026)

1. **Sessions (Decision 5):** Better Auth server-side sessions stored in the database, with a short idle timeout and an absolute lifetime. Access plus refresh tokens only if a non-cookie client is added later.
2. **Layer name:** the data layer is called "repository", as in nuk-cafe-admin.

### Known

- Workers Free gives 10 ms CPU per request; Paid gives 30 s by default. Checked in Cloudflare's docs on Dec 11, 2026.
- D1 Free: 100,000 rows written per day. D1 Paid: 50 million writes a month included, then $1 per million. Checked Dec 11, 2026.
- Cron Triggers run in UTC. Cambodia is UTC+7 with no daylight saving, so Monday 00:00 Cambodia is Sunday 17:00 UTC.
- Cloudflare Browser Run can turn HTML into a PDF, as a fallback for certificates.

### Assumptions

- Heartbeat writes stay well under D1 limits at 5,000 learners (my estimate, not measured).
- Author edits are rare, so a single D1 database is enough. No read replicas needed.
- A short-cached server-rendered catalog is fast enough without KV.

### Verify before or during the first build step

| Item | How | Why it matters |
| --- | --- | --- |
| `pdf-lib` + embedded font on Workers | Small spike: build one certificate PDF in a Worker, measure CPU and bundle size | Decision 3 depends on it |
| Cloudflare Email Sending | Check it is open to your account and its price, or pick Resend | Email verification and password reset need it |
| NuxtHub 0.10 and `@nuxtjs/better-auth` versions | Check current releases and changelogs before copying config | Both move fast; nuk-cafe-admin pins exact versions |
| Better Auth idle and absolute session settings | Read the docs for the installed version | Decision 5 |
| AdSense scripts with CSP | Try ads on a staging public page with the planned CSP | Ads are the revenue plan |
| Google consent rules for EU, UK, CH | Already on the spec's before-launch list | Needed before AdSense |
| YouTube IFrame API on unlisted videos | Test progress events on one unlisted video | Your own videos are unlisted YouTube |

### Risks

- **Faked video progress:** limited by the time cap, and the certificate still needs the exam. Low risk.
- **Exam answers leaking:** the biggest cheating risk. Covered by the mapper test and the deadline check on the server.
- **Agent docs growing again:** the size targets above and the docs test keep them small. Worth a check every few weeks.
- **Cost before income:** Workers Paid ($5 a month) starts before ads earn anything.
