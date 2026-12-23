# E-learning: agent rules

A free, English-only learning site, mainly for learners in Cambodia: courses, quizzes, a final exam, certificates,
points and leaderboards. One author; learners never see correct answers before they submit.

Shared rules for Claude Code and Codex. `app/`, `server/`, `server/db/`, `shared/` and some feature folders have their
own `AGENTS.md`: read it before you change a file there, if your tool has not loaded it.

## Stack

Versions are in `package.json`. TypeScript 6.0 (strict), Node >= 24.15, pnpm 12.29.

- Nuxt 4.7, Vue 3.5, Nuxt UI 4.13, Tailwind CSS 4.3
- NuxtHub 0.10 on Cloudflare Workers (D1, R2), wrangler 4.172, Drizzle ORM 0.45
- oRPC 1.17, Valibot 1.6, Better Auth 1.7
- Vitest 5.1, Playwright 1.65, ESLint 10

## Rules for every file

"Check" names what fails when a rule is broken; "review" means no tool checks it yet.

- Security first: the server decides every rule. Never trust ids, roles or scores sent by the client. Check: `server/orpc/tests/rpc.test.ts` (policies); else review.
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
| Where things are, what is built | [current-state.md](docs/current-state.md) (its Next and Waiting sections first; grep the rest), [README.md](docs/README.md) |
| New feature | [feature-standard.md](docs/feature-standard.md), [architecture.md](docs/architecture.md) |
| A milestone | that milestone's section in [plan.md](docs/plan.md) |
| Product rules | [spec.md](docs/spec.md) |
| Any UI: components, Tailwind, forms | [ui-standard.md](docs/design/ui-standard.md) (always, before writing a template) |
| A screen's design, the redesign | [new-look.md](docs/design/new-look.md) (its Status and notes first) |
| Auth, roles, policies | [security.md](docs/security.md) |
| Tables, migrations | [data-model.md](docs/data-model.md) |
| Security, reliability, data, API rules | [standards/](docs/standards/security.md); before a PR, [review.md](docs/checklists/review.md) |
| A term; a file to copy | [glossary.md](docs/glossary.md), [examples.md](docs/examples.md) |
| Exams, points, certificates, progress | that feature's AGENTS.md, once it exists |
| Document blocks, visual lesson editor | [markdown-lessons.md](docs/markdown-lessons.md#how-to-add-a-block) ("How to add a block"), [0051](docs/decisions/0051-visual-lesson-editor.md) |
| A past choice | [decisions/](docs/decisions/README.md) (search titles first) |
| Tests | [verification.md](docs/verification.md) |

Read long docs by section (`grep -n '^#' <doc>`, then `sed -n` the part you need); never read data-model.md,
tech-stack.md, plan.md or current-state.md whole. Put independent reads and commands in one call, don't re-read what
you just wrote or read, and keep output short (`2>&1 | tail -n 30`; send build and e2e logs to a file and grep it):
every later call re-sends it.

## Verify

CI is the full check (lint, typecheck, all tests, e2e), so no session runs `pnpm check`. Check by risk, when the change
is done, not after every edit ([0069](docs/decisions/0069-session-checks-by-risk.md)):

- UI, copy or docs: `pnpm test:related <changed files>` and `pnpm eslint <changed code files>`. Add
  `test/unit/ui-standard.test.ts` (UI) or `test/unit/docs.test.ts` (docs) to the first command: they read files from
  disk, so no import leads to them. No typecheck, no `test:fast`.
- Server, data, auth, shared code (`shared/`, composables and utils used across features) or config and dependencies:
  the same, then `pnpm test:fast` once, just before pushing.
- Then push; CI runs the rest. A milestone is finished when CI is green.
- Never run e2e in a cloud session unless asked: the host Turnstile needs is blocked there, and CI runs it in shards.
- On a failure, here or in CI, rerun only the failing file. Details: [verification.md](docs/verification.md).

A security, permission or data-integrity guard is proven only when removing it makes a test fail. Other guards need a
test, not the removal run.

## When done

- Update [current-state.md](docs/current-state.md) in place: change only the lines that changed, never append
  history. Keep it under 12 KB: a line or two per milestone under Built; details live in the code, the decisions
  and docs/verification.md. docs/history.md is an archive of the record up to M11: don't read it whole or add to it.
- New decision: add `docs/decisions/NNNN-title.md` and list it in [decisions/README.md](docs/decisions/README.md).
- A review fix leaves a rule behind: a test, a lint rule or one trap line in a feature's `AGENTS.md`
  ([0070](docs/decisions/0070-agent-docs-load-by-folder.md)).
- One milestone per branch and pull request. Never merge, never push to main.
