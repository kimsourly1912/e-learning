# Milestone sessions

How to start a milestone in Claude Code so it uses less of the usage limit. It replaces the prompt
that was in [plan.md](plan.md#handing-a-milestone-to-claude-code).

## Why two sessions

Every call in a session re-sends the whole conversation. In M9 the conversation started at 83K tokens and reached
303K over 79 calls, and re-sending it was about two thirds of the cost. Two shorter sessions per milestone, server
then UI, each start small again: roughly 25 to 30% less for the same work. Part B reads a short handoff instead of
the server code that part A already read.

Use one session (the single prompt below) when a milestone has almost no UI or almost no server work.

## Checks

No session runs `pnpm check` or e2e: CI is the full check. Before each push a session checks by risk
([verification.md](verification.md#while-working-and-before-the-pull-request)). The prompts below say so.

## Part A: server

```markdown
Build part A (server) of milestone M<N> from docs/plan.md: "<milestone title>".

1. Read the Next section of docs/current-state.md and the M<N> section of docs/plan.md. AGENTS.md is already loaded.
2. Show me a short step list before writing code.
3. Build the server side only: schema and migration, repositories, rules, services, procedures, mappers, policies,
   contracts in shared/, and their tests. No pages or Vue components.
4. Work on branch m<N>-<short-name>. Open a draft pull request. Never merge, never push to main.
5. If the spec or data model doesn't answer something, add it to docs/open-questions.md and ask me. Don't guess a
   product rule.
6. While working, run only `pnpm test:related <changed files>`. Run `pnpm test:fast` once, just before pushing. No
   `pnpm check`, no e2e. Prove a guard by removing it only for security, permission and data-integrity guards. On a CI
   failure, rerun only the failing file.
7. Before the pull request, run docs/checklists/review.md on your diff.
8. Finish with CI green. End the pull request description with a "Handoff to part B" section of 40 lines or fewer: each
   procedure (name, policy, input, output, errors), what each page must show, the e2e "Done when" checks still to build,
   and anything open. Don't update docs/current-state.md yet.
```

## Part B: UI

Start a new session after part A's CI is green. Fill in the branch and pull request number.

```markdown
Build part B (UI) of milestone M<N> from docs/plan.md, on branch m<N>-<short-name> and its draft pull request #<PR>.

1. Read the "Handoff to part B" section of pull request #<PR> and app/AGENTS.md. Read server code only where the
   handoff and the contracts in shared/contracts/ don't answer a question.
2. Build the pages and feature UI, their component tests, and the e2e "Done when" checks.
3. Never merge, never push to main. Product questions go to docs/open-questions.md, then ask me.
4. Before pushing, run `pnpm test:related <changed files> test/unit/ui-standard.test.ts` and eslint on the changed
   files; if you also changed server or shared code, `pnpm test:fast` once. No `pnpm check`, no typecheck for UI alone,
   no e2e. On a CI failure, rerun only the failing file.
5. Before the pull request is ready, run docs/checklists/review.md on your diff.
6. Finish with CI green (it runs the full e2e in shards), docs/current-state.md updated in place, and the pull
   request's Before and After filled in.
```

## Single session

```markdown
Build milestone M<N> from docs/plan.md: "<milestone title>".

1. Read the Next section of docs/current-state.md and the M<N> section of docs/plan.md. AGENTS.md is already loaded.
2. Show me a short step list before writing code.
3. Work on branch m<N>-<short-name>. Open a draft pull request. Never merge, never push to main.
4. If the spec or data model doesn't answer something, add it to docs/open-questions.md and ask me. Don't guess a
   product rule.
5. While working, run only `pnpm test:related <changed files>` (plus `test/unit/ui-standard.test.ts` for UI) and
   eslint on the changed files. Run `pnpm test:fast` once, just before pushing server, data, auth or shared code. No
   `pnpm check`, no e2e. Prove a guard by removing it only for security, permission and data-integrity guards. On a CI
   failure, rerun only the failing file.
6. Before the pull request, run docs/checklists/review.md on your diff.
7. Finish with CI green (it runs every "Done when" e2e check) and docs/current-state.md updated in place.
```

## Which model

Sonnet uses much less of the usage limit than Opus. A suggestion for the rest of v1; the pull request review is the
safety net either way.

| Milestone | Part A (server) | Part B (UI) |
| --- | --- | --- |
| M11 Certificate verify page and PDF | Sonnet | Sonnet |
| M12 Leaderboards, badges and reports | Opus (points replay, tie order, weekly job) | Sonnet |
| M13 Account deletion, cleanup and stats | Opus (delete cascade, cleanup job) | Sonnet |
| M14 Ads, legal pages and launch | Opus (CSP, backups, production deploy) | Sonnet |
