# E-learning

A free, English-only learning site for public learners, mainly in Cambodia: courses with videos, documents and quizzes, a final exam, verifiable certificates, points and leaderboards.

Status and what is built: see [docs/current-state.md](docs/current-state.md).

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
pnpm dev                                   # http://localhost:3000 (creates and migrates the local database)
pnpm dev:seed                              # in a second terminal: dev accounts and mock courses
pnpm check                                # lint, typecheck, tests: what CI runs, plus pnpm audit
pnpm test:fast                            # tests without the slow local D1 files, while working
```

No `.env` file is needed for local development; [.env.example](.env.example) lists the optional settings. `pnpm dev:seed` makes accounts for each role, all with password `test123456` (listed in `dev-accounts.local.md`), and a few courses; run it again to reset the accounts. To be the admin, sign in as `author@gmail.com`, then run `pnpm admin:grant --env local --email author@gmail.com`: an admin can't sign in with a password, so sign in first ([decision 0068](docs/decisions/0068-suspend-revoke-and-take-down.md)). Emails (verification, password reset) are printed in the `pnpm dev` terminal. Google sign-in is off unless you set its two values. To start over, stop the server and delete `.data/`.

Agents: start with [AGENTS.md](AGENTS.md).
