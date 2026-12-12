# 0035: The boards read who is visible through a subquery from the profiles feature

Status: accepted (2026-12-12, M12 part A, for review).

## Context

The boards rank `weekly_points` and `learner_stats` (points feature) and must leave out learners who hide
(`profiles.hide_from_leaderboard`), at once and in the rank count too. Decision 0010 lets a repository import only its
own feature's schema, so a join of points and profiles in one repository isn't allowed.

## Decision

- The profiles feature exports `visibleLearnerIds({ db })`, a query builder for `select user_id from profiles where
  hide_from_leaderboard = 0`. The points repository takes it as a `SQLWrapper` and filters with `user_id in (...)` in the
  top 50 read and in the rank count. Neither repository imports the other's table.
- The leaderboard feature owns no table: its service composes the points reads with the profiles reads (nicknames and
  avatars by id) and maps them. The mapper drops a row whose learner hid between the two reads.
- Ties: points desc, reached_at asc, then user id, so two rows with the same score and millisecond keep one order.

## Alternatives

- **An exception to 0010** for a leaderboard repository that joins both tables: one query, but the first crack in a
  rule a test enforces.
- **Copy the hidden flag into the points tables:** profiles would then write points tables in its batch.

## Consequences

- Two reads per board (rows, then profiles), each one indexed query; fine at the expected size (5,000 learners).
- A learner without a profile row isn't shown (profiles are made at sign-up or on the next read).
