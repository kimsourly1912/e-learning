# E-learning: agent rules

Shared rules for Claude Code and Codex. Folder rules in [app/AGENTS.md](app/AGENTS.md) and
[server/AGENTS.md](server/AGENTS.md) load when you work there. Read docs only when the table says so.

## Essential rules

- Security first. The server decides every rule. Never trust ids, roles or scores sent by the client.
- Don't guess. If the spec or docs don't answer it, add it to [docs/open-questions.md](docs/open-questions.md) and ask.
- Functions only, no classes. More than one input: one options interface, destructured in the body.
- One-way chain: procedure -> service -> repository -> schema.
- Every learner query is scoped by the session userId.
- Every edit sends its version (`expectedVersion`); stale gets 409.
- Writes for one use case run in one db.batch.
- Check library APIs against the installed version's docs, not memory.
- App and server imports use `~/` (app only), `#server`, `#shared` and `./`. Never `../`.
- Type-only imports go on their own `import type` line.

## Load context for the task

| Task | Read |
| --- | --- |
| Where things are, what is built | [docs/current-state.md](docs/current-state.md) (its Next and Waiting sections first; grep the rest), [docs/README.md](docs/README.md) |
| New feature | [docs/feature-standard.md](docs/feature-standard.md), [docs/architecture.md](docs/architecture.md) |
| A milestone | that milestone's section in [docs/plan.md](docs/plan.md) |
| Product rules | [docs/spec.md](docs/spec.md) |
| Any UI: components, Tailwind classes, forms | [docs/design/ui-standard.md](docs/design/ui-standard.md) (always, before writing a template) |
| A screen's design, the redesign | [docs/design/new-look.md](docs/design/new-look.md) (its Status and notes first) |
| Auth, roles, policies | [docs/security.md](docs/security.md) |
| Tables, migrations | [docs/data-model.md](docs/data-model.md) |
| Exams, points, certificates, progress | that feature's AGENTS.md, once it exists |
| Document blocks, the visual lesson editor | [docs/markdown-lessons.md](docs/markdown-lessons.md#how-to-add-a-block) ("How to add a block"), [decision 0051](docs/decisions/0051-visual-lesson-editor.md) |
| A past choice | [docs/decisions/](docs/decisions/README.md) (search titles first) |
| Tests | [docs/verification.md](docs/verification.md) |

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
- On a failure, here or in CI, rerun only the failing file. Details: [docs/verification.md](docs/verification.md).

A security, permission or data-integrity guard is proven only when removing it makes a test fail. Other guards need a
test, not the removal run.

## Keep the session lean

Every call re-sends the whole conversation, so what you read stays in each later call's cost.

- Read long docs by section: `grep -n '^#' <doc>`, then `sed -n` the part you need. Never read data-model.md,
  tech-stack.md, plan.md or current-state.md whole.
- Put independent reads and commands in one call. Don't re-read a file you just wrote or a doc you already read.
- Keep output short: `2>&1 | tail -n 30`; send build and e2e logs to a file and grep it.

## When done

- Update [docs/current-state.md](docs/current-state.md) in place: change only the lines that changed, never append
  history. Keep it under 12 KB: a line or two per milestone under Built; details live in the code, the decisions
  and docs/verification.md. docs/history.md is an archive of the record up to M11: don't read it whole or add to it.
- New decision: add `docs/decisions/NNNN-title.md` and list it in [docs/decisions/README.md](docs/decisions/README.md).
- One milestone per branch and pull request. Never merge, never push to main.
