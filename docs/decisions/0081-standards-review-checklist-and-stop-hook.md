# 0081. Standards, review checklist and Stop hook

Accepted on 2026-12-23.

Decided by: the owner, Dec 22, the plan's picks.

## Context

Reviews kept finding the same mistakes: edits lost during a save or a 409, partial failure, missing limits, leaks at
the edges, unsafe migrations, "decided" rules the owner never decided, missed UI states. The rules existed, spread
through long files, and nothing ran the fast checks before an agent stopped. This is the last step of
[0070](0070-agent-docs-load-by-folder.md).

## Decision

- Short standards in `docs/standards/` (security, reliability, data and scale, API): one rule a line, each naming its
  check or "review". The long docs stay the source of the why.
- A review checklist, a glossary, one example file per layer, a pull request template, and new lines in the feature
  template. Trap files for courses, progress and points.
- A Claude Code `Stop` hook (`.claude/settings.json`, `scripts/agent-stop-check.ts`): when files differ from the merge
  base with `origin/main`, it runs eslint on the changed code and the fast file-reading tests (architecture, docs, UI
  standard, contracts, migrations), and exit code 2 sends the failures back to the agent. No typecheck, no
  `test:fast` ([0069](0069-session-checks-by-risk.md)).

## Alternatives

- **Put the rules in `AGENTS.md`:** every session would pay for all of them.
- **A git pre-commit hook:** it needs installing in each container, and runs for people too.
- **Run `test:fast` in the hook:** over a minute at every stop.

## Consequences

- Two places can hold one rule. The standard links to the long doc; change both.
- The hook is Claude Code only; Codex follows `AGENTS.md` and the checklist. CI is still the full check.
- The hook adds a few seconds at each stop on a changed branch, also when nothing changed since the last stop.
- It blocks only on lint errors or failed tests, and once per stop (`stop_hook_active`). A tool or git that can't run
  is reported and let through; CI then catches it. The tools run through Node, so it works on Windows too.
