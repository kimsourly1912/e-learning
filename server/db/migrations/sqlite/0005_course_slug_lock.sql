-- A course's slug is locked once the course was first published (decision 0020): shared links and search results
-- point at /courses/<slug>, so it must never change after published_at is set, also after an unpublish.
-- The courses service refuses first with 409 SLUG_LOCKED; this trigger is the final guard. A CHECK can't compare
-- the old and new row, so it is a trigger.
-- To allow slug changes again: a new migration with `DROP TRIGGER courses_slug_locked;` plus the steps in
-- decision 0020.
CREATE TRIGGER `courses_slug_locked` BEFORE UPDATE OF `slug` ON `courses`
WHEN OLD.`published_at` IS NOT NULL AND NEW.`slug` <> OLD.`slug`
BEGIN
  SELECT RAISE(ABORT, 'COURSE_SLUG_LOCKED');
END;
