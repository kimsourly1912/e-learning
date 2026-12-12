# 0033: At most 20 lessons a day pay points

Status: accepted (2026-12-12, owner's decision, M12 part A).

## Context

Before the leaderboard goes live, the owner asked whether a learner can farm lesson points by running many lessons at
once. They can. Each video lesson keeps its own heartbeat clock (`lesson_progress.last_beat_at`,
[decision 0025](0025-heartbeat-credit-compare-and-set.md)), so ten lessons playing in parallel all earn credit, and a
document lesson completes on a click. A script could collect 5 points for every video and document lesson in the
catalog in about one video's length of real time, enough to top a weekly board.

## Decision

- At most `LESSON_AWARDS_PER_DAY` = 20 `lesson_done` awards are paid per learner per Cambodia day (100 points).
- The check is inside the ledger insert (`INSERT ... SELECT ... WHERE (count of today's lesson_done rows) < 20`), one
  statement, so two tabs can't both take the last place (D1 runs one write at a time).
- A lesson past the cap still completes (progress, the exam unlock) but pays nothing, and is never paid later: the award
  is asked for only when the lesson completes, once.
- The verify replay counts toward the cap: it pays the learner's first 20 lessons by completion time. Otherwise studying
  unverified and verifying later would skip the cap. The set is fixed by completion order, so a rerun pays no others.
- Quiz first passes (graded on the server) and finished courses are not capped.

## Alternatives

- **One watch clock per learner** for all their video lessons: closes parallel videos, but needs a new column, makes
  every heartbeat write one shared row, and does nothing for documents.
- **A looser cap (40)** or **no fix for v1**: offered; the owner chose 20.

## Consequences

- A real learner who finishes more than 20 short lessons in one day earns nothing for the rest that day.
- A farmer still gets up to 100 lesson points a day per account; many accounts stay a known risk (email verification and
  reports reduce it).
- `scripts/rebuild-point-totals.sql` needs no change: it sums the ledger, which already holds only paid rows.
