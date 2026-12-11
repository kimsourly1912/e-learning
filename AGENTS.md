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
  `spikes/` are standalone throwaway Workers and may use relative paths.
- Type-only imports go on their own `import type` line.

## Load context for the task

| Task | Read |
| --- | --- |
| Where things are, what is built | [docs/current-state.md](docs/current-state.md), [docs/README.md](docs/README.md) |
| New feature | [docs/feature-standard.md](docs/feature-standard.md), [docs/architecture.md](docs/architecture.md) |
| A milestone | that milestone's section in [docs/plan.md](docs/plan.md) |
| Product rules | [docs/spec.md](docs/spec.md) |
| Auth, roles, policies | [docs/security.md](docs/security.md) |
| Tables, migrations | [docs/data-model.md](docs/data-model.md) |
| Exams, points, certificates, progress | that feature's AGENTS.md, once it exists |
| A past choice | [docs/decisions/](docs/decisions/README.md) (search titles first) |
| Tests | [docs/verification.md](docs/verification.md) |

## Verify

```sh
pnpm lint && pnpm typecheck && pnpm test
```

A guard is proven only when removing it makes a test fail.

## When done

- Rewrite [docs/current-state.md](docs/current-state.md) (rewrite, don't append).
- New decision: add `docs/decisions/NNNN-title.md` and list it in [docs/decisions/README.md](docs/decisions/README.md).
- One milestone per branch and pull request. Never merge, never push to main.
