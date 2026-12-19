# Milestone sessions

How to start a milestone in Claude Code so it uses less of the usage limit. This replaces the prompt in
[plan.md](plan.md#handing-a-milestone-to-claude-code) until that section is updated.

## Why two sessions

Every call in a session re-sends the whole conversation. In M9 the conversation started at 83K tokens and reached
303K over 79 calls, and re-sending it was about two thirds of the cost. Two shorter sessions per milestone, server
then UI, each start small again: roughly 25 to 30% less for the same work. Part B reads a short handoff instead of
the server code that part A already read.

Use one session (the single prompt below) when a milestone has almost no UI or almost no server work.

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
6. Finish with `pnpm check` passing and CI green. Don't run e2e here; CI does. End the pull request description with a "Handoff to part B"
   section of 40 lines or fewer: each procedure (name, policy, input, output, errors), what each page must show,
   the e2e "Done when" checks still to build, and anything open. Don't update docs/current-state.md yet.
```

## Part B: UI

Start a new session after part A's CI is green. Fill in the branch and pull request number.

```markdown
Build part B (UI) of milestone M<N> from docs/plan.md, on branch m<N>-<short-name> and its draft pull request #<PR>.

1. Read the "Handoff to part B" section of pull request #<PR> and app/AGENTS.md. Read server code only where the
   handoff and the contracts in shared/contracts/ don't answer a question.
2. Build the pages and feature UI, their component tests, and the e2e "Done when" checks.
3. Never merge, never push to main. Product questions go to docs/open-questions.md, then ask me.
4. Finish with `pnpm check` passing and CI green (CI runs the full e2e in shards; don't run it in a cloud session),
   docs/current-state.md updated in place, and the pull request's Before and After filled in.
```

## Single session

```markdown
Build milestone M<N> from docs/plan.md: "<milestone title>".

1. Read the Next section of docs/current-state.md and the M<N> section of docs/plan.md. AGENTS.md is already loaded.
2. Show me a short step list before writing code.
3. Work on branch m<N>-<short-name>. Open a draft pull request. Never merge, never push to main.
4. If the spec or data model doesn't answer something, add it to docs/open-questions.md and ask me. Don't guess a
   product rule.
5. Finish with `pnpm check` passing, CI green (it runs every "Done when" e2e check; don't run e2e in a cloud
   session), and docs/current-state.md updated in place.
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
