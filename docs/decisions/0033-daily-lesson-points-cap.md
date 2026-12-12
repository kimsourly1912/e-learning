# 0033: At most 20 lessons a day pay points

Status: accepted (2026-12-12, owner's decision, M12 part A). Amended the same day at the M12 review (owner's
decision): quiz lessons count toward the cap.

## Context

Before the leaderboard goes live, the owner asked whether a learner can farm lesson points by running many lessons at
once. They can. Each video lesson keeps its own heartbeat clock (`lesson_progress.last_beat_at`,
[decision 0025](0025-heartbeat-credit-compare-and-set.md)), so ten lessons playing in parallel all earn credit, and a
document lesson completes on a click. A script could collect 5 points for every video and document lesson in the
catalog in about one video's length of real time, enough to top a weekly board.

## Decision

- At most `LESSON_AWARDS_PER_DAY` = 20 lessons of any kind are paid per learner per Cambodia day: `lesson_done`
  (video and document lessons) and `quiz_first_pass` (quiz lessons) share the cap (`DAILY_CAPPED_REASONS`).
- The check is inside the ledger insert (`INSERT ... SELECT ... WHERE (count of today's capped rows) < 20`), one
  statement, so two tabs can't both take the last place (D1 runs one write at a time).
- A lesson past the cap still completes (progress, the exam unlock) but pays nothing, and is never paid later: the award
  is asked for only when the lesson completes, once.
- The verify replay counts toward the cap: it pays the learner's first 20 lessons of any kind by completion time. Otherwise studying
  unverified and verifying later would skip the cap. The set is fixed by completion order, so a rerun pays no others.
- Finished courses are not capped (the exam has its own tries and waits).

### Amendment at the M12 review: quizzes share the cap

The first version left quiz first passes uncapped because the server grades them. But a quiz shows which answers were
right, never the correct one, and allows unlimited tries (M9), with 10 submits a minute. A script can learn a quiz's
answers in a few tries, so it could still collect 20 points per quiz lesson, a few quizzes a minute: thousands of
points an hour, far more than the lesson cap stopped. Counting quiz lessons in the same cap closes that, keeps one
simple rule ("20 lessons a day") and also bounds the verify replay's batch to 20 lesson awards.

## Alternatives

- **One watch clock per learner** for all their video lessons: closes parallel videos, but needs a new column, makes
  every heartbeat write one shared row, and does nothing for documents.
- **A looser cap (40)** or **no fix for v1**: offered; the owner chose 20.

## Consequences

- A real learner who finishes more than 20 short lessons in one day earns nothing for the rest that day.
- A farmer still gets up to 400 lesson points a day per account (20 quiz lessons); many accounts stay a known risk (email verification and
  reports reduce it).
- `scripts/rebuild-point-totals.sql` needs no change: it sums the ledger, which already holds only paid rows.
