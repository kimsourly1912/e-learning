# 0055. CI runs once, on the pull request

Accepted on 2026-12-19 (owner). What a session runs was refined by [0069](0069-session-checks-by-risk.md).

## Context

`ci.yml` ran on `pull_request` and again on `push` to main, and `deploy-staging.yml` waited for that second run
(`workflow_run`). The same tests ran twice for the same code, and a deploy waited for the slower second run.

## Decision

- `ci.yml` runs on `pull_request` (and `workflow_dispatch` for a manual run). It does not run on push to main.
- `deploy-staging.yml` runs on push to main and checks out `github.sha`. `deploy-production.yml` still follows a
  successful "Deploy staging" run and checks out that run's `head_sha`.
- Tests run once, on the pull request. This is safe only while the main ruleset requires the checks `Check` and `e2e`
  **and** "Require branches to be up to date before merging": then the commit that lands on main is the code CI tested.
- Keep the job names `Check` and `e2e`: the ruleset requires them. Both are final jobs that need every job behind
  them and fail unless each one succeeded (a skipped or cancelled job fails them too).
- The work runs as parallel jobs, because public repository minutes are free and the wall time is the slowest job:
  static checks, `test:fast`, the d1 project in 3 `vitest --shard` runners, and e2e in 4 `playwright --shard` runners.
  Each e2e shard has its own `wrangler dev` and local D1, so shards never share a database, and builds the Worker
  itself. A shared build job that passed `.output` on was tried and was slower (the shards waited for it). Playwright
  runs with `fullyParallel` so a shard takes tests, not whole files: one 16-test spec had made one shard twice as slow.
- Sessions don't repeat that work: small changes run the touched files and `pnpm test:fast`, then push; `pnpm check`
  is for a milestone finish; e2e is never run in a cloud session unless asked (AGENTS.md, Verify).

## Alternatives

- Keep CI on both events: safe without the ruleset setting, but runs everything twice and delays the deploy.
- A merge queue: also tests the merged result, but adds a service the project doesn't need yet.

## Consequences

- If the up-to-date rule is turned off, a merge can land code that never ran together with main's latest commits.
- A direct push to main (an admin bypass of the ruleset) deploys untested code to staging, and then production waits
  for approval. Don't bypass the ruleset.
