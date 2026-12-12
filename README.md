# E-learning

A free, English-only learning site for public learners, mainly in Cambodia: courses with videos, documents and quizzes, a final exam, verifiable certificates, points and leaderboards.

Status: milestone 1 (project setup) built. See [docs/current-state.md](docs/current-state.md).

## Docs

- [docs/spec.md](docs/spec.md): what v1 does (product rules)
- [docs/tech-stack.md](docs/tech-stack.md): stack, architecture and agent docs plan
- [docs/data-model.md](docs/data-model.md): tables, constraints and delete rules
- [docs/plan.md](docs/plan.md): the build plan, 14 milestones in order

Stack: Nuxt 4 full-stack on one Cloudflare Worker, D1 with Drizzle, R2, Better Auth, oRPC.

## Getting started

Needs Node 24 and pnpm 12 (`corepack enable` picks the version from package.json).

```sh
pnpm install
pnpm dev                                   # http://localhost:3000
pnpm check                                # lint, typecheck, tests: what CI runs, plus pnpm audit
pnpm test:fast                            # tests without the slow local D1 files, while working
```

Agents: start with [AGENTS.md](AGENTS.md).
