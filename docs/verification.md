# Verification

## Commands

| Command | What it runs |
| --- | --- |
| `pnpm lint` | ESLint over the whole repo (Nuxt flat config) |
| `pnpm typecheck` | `nuxt typecheck` (vue-tsc) for the app, then `tsc` for the spike Worker |
| `pnpm test` | All Vitest projects |
| `pnpm test:unit` | The `unit` project: `test/unit/**` (docs and architecture tests) |
| `pnpm test:spike` | The `spike` project: `spikes/*/test/**` |
| `pnpm audit --audit-level high` | Known vulnerabilities at high or critical |

CI runs lint, typecheck, audit and `pnpm test` on every pull request (`.github/workflows/ci.yml`).

## Test layers

| Layer | Where | What it covers | From |
| --- | --- | --- | --- |
| Docs | `test/unit/docs.test.ts` | Markdown links and anchors resolve, decision files are named and listed, AGENTS.md files stay small | M1 |
| Architecture | `test/unit/architecture.test.ts` | Repositories import only their own feature's schema file (decision 0010) | M1 |
| Spike | `spikes/certificate-pdf/test/` | The certificate builder returns a PDF | M1 |
| Rules | `server/features/<f>/tests/*.rules.test.ts` | Pure functions, no database | M2 |
| Server | `server/features/<f>/tests/*.service.test.ts` | Services on SQLite built from the real migrations | M2 |
| End to end | `test/e2e/` | A few Playwright flows | M2 |

## Proving a guard

A guard (a constraint, a policy, a version check, a row-count check) is proven only when removing it makes a
test fail. When you add one:

1. Write the test that hits the guard.
2. Remove or weaken the guard and run the test. It must fail.
3. Put the guard back. The test must pass.

## Docs test rules

- Every relative link in a Markdown file must point at a file or folder that exists, and every `#anchor` must
  match a heading in the target file.
- Every file in `docs/decisions/` is named `NNNN-kebab-title.md` and is linked from `docs/decisions/README.md`.
- `AGENTS.md` stays under 6 KiB; `app/AGENTS.md` under 3 KiB; `server/AGENTS.md` under 4 KiB.
