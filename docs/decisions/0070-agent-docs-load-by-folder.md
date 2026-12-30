# 0070. Agent docs load by folder and name their checks

Accepted on 2026-12-22.

Decided by: the owner, Dec 22, "yes go with all your picks".

## Context

An audit found that the folder rules never loaded in Claude Code. The root has a `CLAUDE.md`, so Claude Code reads a
nested `AGENTS.md` only if the agent opens it
([memory docs](https://code.claude.com/docs/en/memory), "When Claude Code reads AGENTS.md"). A subdirectory
`CLAUDE.md` does load when the agent reads, writes or edits a file there. Only a few of the written rules had a tool
behind them, and nothing said which.

## Decision

- Four tiers:
  1. Enforced: tests and lint. They hold without anyone reading anything.
  2. Root map: `AGENTS.md`, under 100 lines, loaded in every session.
  3. Folder files: an `AGENTS.md` per folder with its own rules, and a sibling `CLAUDE.md` that is exactly `@AGENTS.md`.
  4. Standards and reference: docs read for a task, from the table in the root map.
- Every rule line names what checks it: a test, a lint rule, or "review". `test/unit/docs.test.ts` fails a
  nested `AGENTS.md` rule without one; only `app/AGENTS.md` is still excepted.
- Every review fix leaves a rule behind: a test, a lint rule or one trap line in a feature `AGENTS.md`.

## Alternatives

- `.claude/rules` with `paths`: Claude Code only; Codex ignores it.
- The `claude-md-and-agents-md` setting: per person, not in the repository.
- One big root file: every session pays for every folder's rules.

## Consequences

- `test/unit/docs.test.ts` fails when a nested `AGENTS.md` has no `CLAUDE.md`, when a `CLAUDE.md` holds anything else,
  or when a file outgrows its limit.
- Codex's loading of nested files was not checked (its docs host is blocked in cloud sessions). The root map tells an
  agent to read a folder's `AGENTS.md` if its tool has not.
- Later pull requests: S2 adds lint rules; S3 adds layer and contract tests; S4 adds standards in `docs/standards/`, a
  review checklist, examples, a pull request template and a Stop hook.
