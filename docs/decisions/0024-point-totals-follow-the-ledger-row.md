# 0024: Point totals are copied from the ledger row, and rebuilt by a SQL file

Status: accepted (2026-12-11, M7).

## Context

[data-model.md](../data-model.md#how-an-award-is-written) sets the design: `point_events` is the truth, each award
is one batch, and the totals move only if the ledger row was inserted (`where exists (... id = :id)`). It leaves
three details open:

- How the totals get their numbers. The sketch repeats the points and dates as parameters next to the guard.
- What "when the total last changed" (`reached_at`, the leaderboard tie-break) means when two requests commit out of
  order. Each request takes `now` when it starts; one that started at 23:59:59.9 can commit after one stamped
  00:00:00.1. A plain `reached_at = excluded.reached_at` would move the time backwards, and a late action stamped
  "yesterday" would reset the streak to 1 (the sketch's `else 1`).
- What "a script rebuilds totals from the ledger" is (plan M7).

## Decision

- **Totals are `INSERT ... SELECT` from the ledger row by its id** (`addEventToWeeklyStatement`,
  `addEventToStatsStatement` in `server/features/points/points.repository.ts`). The select is the guard: a repeat
  selects no row and moves nothing. The points, week and time come from the row itself, so a total can't disagree
  with the ledger row that moved it.
- **Times only move forward.** `reached_at`, `total_reached_at` and `updated_at` take `max(old, new)`. The streak
  update runs only while `last_active_date` is empty or before today, so a late action never moves the streak back,
  and `streak_day` is paid only when `last_active_date` is today. With these rules the live totals always equal a
  rebuild from the ledger.
- **Nothing is written for an unverified learner** (owner's answer, Dec 11). Streak days are then exactly the
  `streak_day` ledger rows, so streaks can be rebuilt too.
- **The rebuild is a SQL file**, `scripts/rebuild-point-totals.sql`, run with
  `pnpm wrangler d1 execute DB --env <env> --remote --file scripts/rebuild-point-totals.sql`. It upserts the values
  worked out from the ledger and deletes rows with no ledger rows behind them; streaks come from runs of consecutive
  `streak_day` dates (window functions). Badges are not touched. Every statement sets values, never adds, so it is
  safe to run twice and while awards keep coming.

## Alternatives

- **The sketch's `select :userId, :week, 5, :now where exists (...)`.** Works the same, but repeats the values the
  ledger row already holds.
- **A TypeScript script or a job.** It would need D1 credentials outside Wrangler, or a route or cron with its own
  policy, for a repair the owner runs by hand rarely. A SQL file runs with the tool the owner already uses.
- **Delete all totals, then insert them again.** Simpler SQL, but an award between the two statements would hit the
  primary key or be lost.

## Consequences

- `server/features/points/tests/scenarios.ts` runs on SQLite and on local D1, and its rebuild test runs this file
  statement by statement and compares the result with the live totals.
- M12's replay on verification must pay without the streak statements (streak days are not paid back); add that as
  an option to `pointAwardSteps` then.
- If the award rules change (a new reason, a different streak rule), change the rebuild file in the same pull request.
