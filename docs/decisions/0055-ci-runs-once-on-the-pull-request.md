# 0055. CI runs once, on the pull request

Accepted on 2026-12-19 (owner).

## Context

`ci.yml` ran on `pull_request` and again on `push` to main, and `deploy-staging.yml` waited for that second run
(`workflow_run`). The same tests ran twice for the same code, and a deploy waited for the slower second run.

## Decision

- `ci.yml` runs on `pull_request` (and `workflow_dispatch` for a manual run). It does not run on push to main.
- `deploy-staging.yml` runs on push to main and checks out `github.sha`. `deploy-production.yml` still follows a
  successful "Deploy staging" run and checks out that run's `head_sha`.
- Tests run once, on the pull request. This is safe only while the main ruleset requires the checks `Check` and `e2e`
  **and** "Require branches to be up to date before merging": then the commit that lands on main is the code CI tested.
- Keep the job names `Check` and `e2e`: the ruleset requires them.

## Alternatives

- Keep CI on both events: safe without the ruleset setting, but runs everything twice and delays the deploy.
- A merge queue: also tests the merged result, but adds a service the project doesn't need yet.

## Consequences

- If the up-to-date rule is turned off, a merge can land code that never ran together with main's latest commits.
- A direct push to main (an admin bypass of the ruleset) deploys untested code to staging, and then production waits
  for approval. Don't bypass the ruleset.
