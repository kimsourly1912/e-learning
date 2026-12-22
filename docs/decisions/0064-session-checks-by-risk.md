# 0064. Agent sessions check by risk; CI is the full check

Accepted on 2026-12-22 (owner). Refines [0055](0055-ci-runs-once-on-the-pull-request.md).

## Context

Even a small UI change took a long time, locally and in cloud sessions, because the agent kept running tests: the
touched files plus `pnpm test:fast` (3,444 tests, about 85 s on 4 cores) on every change, `pnpm check` with the slow d1
files at a milestone finish, and a removal run for every guard. CI already runs all of it in parallel on the pull
request, which must be green to merge.

## Decision

- UI, copy and docs changes run only the related tests (`pnpm test:related`) and eslint on the changed files.
- Server, data, auth, shared-code and config changes also run `pnpm test:fast` once, just before pushing.
- No session runs `pnpm check`. The script stays for a person who wants it.
- "Remove the guard and see the test fail" is only for security, permission and data-integrity guards.
- On a failure, rerun only the failing file.

The commands are in [verification.md](../verification.md#while-working-and-before-the-pull-request).

## Alternatives

- `test:fast` on every change: catches a far-off break before the push, at the cost of the time this removes.
- Run nothing and wait for CI: a simple mistake then costs a push and a CI round, slower than a few seconds of tests.

## Consequences

- A UI change can now fail in CI (typecheck, or a test `related` could not link) where a session used to catch it first.
  It can't merge: the ruleset requires `Check` and `e2e`.
- `related` sees only imports. Tests that read files from disk must be named.
