# E-learning: agent rules

A free, English-only learning site, mainly for learners in Cambodia: courses, quizzes, a final exam, certificates,
points and leaderboards. Approved authors own their courses; learners never see correct answers before they submit.

For Claude Code and Codex. `app/`, `server/`, `server/db/`, `shared/` and some feature folders have their own
`AGENTS.md`: read it before you change a file there, if not loaded.

## Stack

Exact versions: `package.json`. TypeScript 6 (strict), Node 24, pnpm 12.

- Nuxt 4, Vue 3, Nuxt UI 4, Tailwind CSS 4
- NuxtHub 0.10 on Cloudflare Workers (D1, R2), wrangler 4, Drizzle ORM 0.45
- oRPC 1, Valibot 1, Better Auth 1
- Vitest 5, Playwright 1, ESLint 10

## Rules for every file

"Check" names what fails when a rule is broken; "review" means no tool checks it yet.

- Security first: the server decides every rule. Never trust ids, roles or scores sent by the client. Check: `server/orpc/tests/rpc.test.ts` (policies); else review.
- Work alone. Before any subagent, workflow or agent team, even from a skill: tell the owner how many, that it can
  use up the usage limit, and a cheaper way; wait for a yes. Check: `.claude/settings.json`.
- Don't guess: if the spec or docs don't answer it, add it to [docs/open-questions.md](docs/open-questions.md) and ask. Check: review.
- Functions only, no classes. Check: `pnpm lint` (`no-restricted-syntax`).
- More than one input: one options interface, destructured in the body. Check: `pnpm lint` (`no-restricted-syntax`,
  function declarations; arrows are review).
- One-way chain: procedure -> service -> repository -> schema. Check: `test/unit/architecture.test.ts`.
- Every learner query is scoped by the session userId. Check: `test/unit/architecture.test.ts` (`userId` in repositories); else review.
- Every edit sends its version (`expectedVersion`); stale gets 409. Check: `test/unit/contracts.test.ts` (inputs); else the feature's tests.
- Writes for one use case run in one db.batch. Check: review.
- Check library APIs against the installed version's docs, not memory. Check: review.
- App and server imports use `~/` (app only), `#server`, `#shared` and `./`. Never `../`. Check: `pnpm lint` (`no-restricted-imports`, `no-restricted-syntax`).
- Type-only imports go on their own `import type` line. Check: `pnpm lint` (`import/consistent-type-specifier-style`, and a type-only
  statement); else review.

## Commands

- `pnpm dev`; `pnpm dev:seed` for local data ([README.md](README.md))
- `pnpm test:related <files>`, `pnpm eslint <files>`, `pnpm test:fast`
- `pnpm db:generate --name <name>` ([server/db/AGENTS.md](server/db/AGENTS.md) first)

## Load context for the task

| Task | Read |
| --- | --- |
| Where things are, what is built | [current-state.md](docs/current-state.md) (Next and Waiting first; grep the rest), [README.md](docs/README.md) |
| New feature | [feature-standard.md](docs/feature-standard.md), [architecture.md](docs/architecture.md) |
| A milestone | that milestone's section in [plan.md](docs/plan.md) |
| Product rules | [spec.md](docs/spec.md) |
| Any UI: components, Tailwind, forms | [ui-standard.md](docs/design/ui-standard.md) (before any template) |
| A screen's design, the redesign | [new-look.md](docs/design/new-look.md) (Status and notes first) |
| Auth, roles, policies | [security.md](docs/security.md) |
| Tables, migrations | [data-model.md](docs/data-model.md) |
| Security, reliability, data, API rules | [standards/](docs/standards/security.md); before a PR, [review.md](docs/checklists/review.md) |
| A term; a file to copy | [glossary.md](docs/glossary.md), [examples.md](docs/examples.md) |
| Courses, exams, points, certificates, progress | its `AGENTS.md` in `server/features/` |
| Document blocks, visual lesson editor | [markdown-lessons.md](docs/markdown-lessons.md#how-to-add-a-block), [0051](docs/decisions/0051-visual-lesson-editor.md) |
| A past choice | [decisions/](docs/decisions/README.md) (search titles first) |
| Tests | [verification.md](docs/verification.md) |

Read long docs by section (`grep -n '^#' <doc>`, then only that part); never read data-model.md, tech-stack.md,
plan.md or current-state.md whole. Put independent reads in one call, don't re-read what you just wrote, and keep
output short (`2>&1 | tail -n 30`; build and e2e logs go to a file): every later call re-sends it.

## Verify

CI is the full check (lint, typecheck, all tests, e2e), so no session runs `pnpm check`. Check by risk, when the change
is done, not after every edit ([0069](docs/decisions/0069-session-checks-by-risk.md)):

- UI, copy or docs: `pnpm test:related <changed files>` and `pnpm eslint <changed code files>`. Add
  `test/unit/ui-standard.test.ts` (UI) or `test/unit/docs.test.ts` (docs) to the first command: they read files from
  disk, so no import leads to them. No typecheck, no `test:fast`.
- Server, data, auth, shared code (`shared/`, composables and utils used across features) or config and dependencies:
  the same, then `pnpm test:fast` once, just before pushing.
- Then push; CI runs the rest. A milestone is finished when CI is green.
- Never run e2e in a cloud session unless asked: the host Turnstile needs is blocked there.
- On a failure, rerun only the failing file.
- Claude Code's Stop hook runs eslint and the file-reading tests: fix what it reports.

A security, permission or data-integrity guard is proven only when removing it makes a test fail. Other guards need a
test, not the removal run.

## When done

- Update [current-state.md](docs/current-state.md) in place: change only the lines that changed, never append
  history. Under 12 KB: a line or two per milestone under Built; details live in the code and the decisions.
  Don't read or extend docs/history.md (old archive).
- New decision: add `docs/decisions/NNNN-title.md` and list it in [decisions/README.md](docs/decisions/README.md).
- A review fix leaves a rule behind: a test, a lint rule or one trap line in a feature's `AGENTS.md`
  ([0070](docs/decisions/0070-agent-docs-load-by-folder.md)).
- One milestone per branch and pull request. Never merge, never push to main.
