-- M16: lesson pages become public at /courses/<course slug>/<lesson slug> (decision 0047). From now on the courses
-- service locks a lesson's slug when its course is published or when it is added to a published course; this locks
-- the slugs of lessons that are already public, in courses published before this deploy (docs/markdown-lessons.md,
-- "Changed by the spike" item 11). Removed lessons are left as they are: they are never shown. The time is now in
-- UTC milliseconds, like every stored time. Safe to run on an empty database and harmless if the code is rolled back
-- (M15's code never reads slug_locked_at except to refuse a slug change).
UPDATE `lessons` SET `slug_locked_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
WHERE `slug_locked_at` IS NULL
  AND `removed_at` IS NULL
  AND `course_id` IN (SELECT `id` FROM `courses` WHERE `status` = 'published');
