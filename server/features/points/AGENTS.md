# Points feature: traps

- Pay only through `pointAwardSteps`, inside the batch that records the action. The ledger key (learner, reason, item)
  pays once, and totals move only with a new ledger row
  ([0024](../../../docs/decisions/0024-point-totals-follow-the-ledger-row.md)). Check: `tests/scenarios.ts`.
- A new or changed award rule changes `scripts/rebuild-point-totals.sql` too. Check: `tests/scenarios.ts` (the rebuild).
- Nothing for an unverified learner or a course's owner. Check: `tests/scenarios.ts`.
- At most 20 lessons a day pay, quizzes included, the verify replay too
  ([0033](../../../docs/decisions/0033-daily-lesson-points-cap.md)). Check: `tests/scenarios.ts`.
- A late certificate or the replay pays no streak day (`payStreak: false`)
  ([0034](../../../docs/decisions/0034-verify-replay-and-late-certificates-pay-no-streak-day.md)). Check: `tests/scenarios.ts`.
- Days and weeks are Cambodia's, through `server/utils/time.ts` only. Check: `tests/scenarios.ts` (across midnight).
- Boards don't read the profiles table: visible learners come as a subquery from that feature
  ([0035](../../../docs/decisions/0035-boards-read-visible-learners-through-a-profiles-subquery.md)).
  Check: `test/unit/architecture.test.ts` (schema imports), `../leaderboard/tests/scenarios.ts`.
- Raw SQL with bound parameters crashes D1 batches, and a statement takes 100 parameters
  ([0012](../../../docs/decisions/0012-batch-guards-inside-sql.md)). Check: `tests/points.d1.test.ts`.
