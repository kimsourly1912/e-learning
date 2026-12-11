-- Rebuilds the running point totals and streaks from the ledger, point_events (data-model.md "Points, streaks,
-- badges and leaderboards"). Run it when a total looks wrong:
--   pnpm wrangler d1 execute DB --env staging --remote --file scripts/rebuild-point-totals.sql
-- (--env production for production; --local to try it on a local database first).
--
-- Safe while awards keep coming: each statement sets values computed from the ledger as it stands at that moment
-- (no delete-then-insert), and an award batch is atomic, so it lands wholly before or after each statement.
-- Badges are not touched: they are given once and stay.
-- The rebuild test in server/features/points/tests/scenarios.ts (run on SQLite and local D1) runs this file and checks it
-- gives back the live totals.

-- 1. Weekly totals. reached_at is the time of that week's last award, as each award sets it.
INSERT INTO weekly_points (user_id, week_start, points, reached_at)
SELECT user_id, week_start, sum(points), max(created_at)
FROM point_events
WHERE true
GROUP BY user_id, week_start
ON CONFLICT (user_id, week_start) DO UPDATE SET points = excluded.points, reached_at = excluded.reached_at;

DELETE FROM weekly_points
WHERE NOT EXISTS (
  SELECT 1 FROM point_events
  WHERE point_events.user_id = weekly_points.user_id AND point_events.week_start = weekly_points.week_start
);

-- 2. All-time totals and streaks. Every streak day pays one streak_day row (item_key = the Cambodia date), so the
-- streak is the run of consecutive streak_day dates: dates in one run share julianday(date) - row number.
WITH streak_days AS (
  SELECT user_id, item_key AS day,
         julianday(item_key) - row_number() OVER (PARTITION BY user_id ORDER BY item_key) AS run_key
  FROM point_events
  WHERE reason = 'streak_day'
),
runs AS (
  SELECT user_id, count(*) AS days, max(day) AS last_day
  FROM streak_days
  GROUP BY user_id, run_key
),
streaks AS (
  SELECT user_id, days AS current_streak, last_day AS last_active_date,
         max(days) OVER (PARTITION BY user_id) AS longest_streak,
         row_number() OVER (PARTITION BY user_id ORDER BY last_day DESC) AS newest
  FROM runs
),
totals AS (
  SELECT user_id, sum(points) AS total_points, max(created_at) AS last_award_at
  FROM point_events
  GROUP BY user_id
)
INSERT INTO learner_stats (user_id, total_points, total_reached_at, current_streak, longest_streak, last_active_date, updated_at)
SELECT totals.user_id, totals.total_points, totals.last_award_at,
       coalesce(streaks.current_streak, 0), coalesce(streaks.longest_streak, 0), streaks.last_active_date,
       totals.last_award_at
FROM totals
LEFT JOIN streaks ON streaks.user_id = totals.user_id AND streaks.newest = 1
WHERE true
ON CONFLICT (user_id) DO UPDATE SET
  total_points = excluded.total_points,
  total_reached_at = excluded.total_reached_at,
  current_streak = excluded.current_streak,
  longest_streak = excluded.longest_streak,
  last_active_date = excluded.last_active_date,
  updated_at = excluded.updated_at;

DELETE FROM learner_stats
WHERE NOT EXISTS (SELECT 1 FROM point_events WHERE point_events.user_id = learner_stats.user_id);
