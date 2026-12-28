-- Archived courses (decision 0086): the owner puts a course away and can restore it.
--
-- Safe with the old code still live (server/db/AGENTS.md): a nullable column it never reads, and triggers that fire only
-- for an archived course, which only the new code makes.
ALTER TABLE `courses` ADD `archived_at` integer;--> statement-breakpoint

-- Read-only while archived, whatever path the write takes. Archiving, restoring, the admin's takedown and restore, the
-- version (with file_version, which follows it) and an open update's base_version still pass: they aren't in this list.
CREATE TRIGGER `courses_archived_read_only` BEFORE UPDATE OF `slug`, `title`, `summary`, `description`, `cover_key`, `category_id`, `access_type`, `exam_questions_per_try`, `exam_enabled` ON `courses`
WHEN OLD.`archived_at` IS NOT NULL
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint
-- Archiving a published course must unpublish it in the same statement, and a restore never publishes.
CREATE TRIGGER `courses_archived_not_published` BEFORE UPDATE OF `status`, `archived_at` ON `courses`
WHEN NEW.`status` = 'published' AND (OLD.`archived_at` IS NOT NULL OR NEW.`archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint

-- When a course is deleted its row is already gone when the cascades remove its content, so a delete passes.
CREATE TRIGGER `sections_archived_insert` BEFORE INSERT ON `sections`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint
CREATE TRIGGER `sections_archived_update` BEFORE UPDATE ON `sections`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint
CREATE TRIGGER `sections_archived_delete` BEFORE DELETE ON `sections`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = OLD.`course_id` AND `archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint
CREATE TRIGGER `lessons_archived_insert` BEFORE INSERT ON `lessons`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint
CREATE TRIGGER `lessons_archived_update` BEFORE UPDATE ON `lessons`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint
CREATE TRIGGER `lessons_archived_delete` BEFORE DELETE ON `lessons`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = OLD.`course_id` AND `archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint
CREATE TRIGGER `questions_archived_insert` BEFORE INSERT ON `questions`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint
CREATE TRIGGER `questions_archived_update` BEFORE UPDATE ON `questions`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint
CREATE TRIGGER `questions_archived_delete` BEFORE DELETE ON `questions`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = OLD.`course_id` AND `archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint

-- An open update stays as it is. Its sections, lessons and questions need no triggers of their own: every write to them
-- moves course_updates.version on (0019), which this refuses.
CREATE TRIGGER `course_updates_archived_insert` BEFORE INSERT ON `course_updates`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint
CREATE TRIGGER `course_updates_archived_update` BEFORE UPDATE OF `id`, `version`, `applying`, `title`, `summary`, `description`, `cover_key`, `category_id`, `exam_enabled`, `exam_questions_per_try`, `file_version` ON `course_updates`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;--> statement-breakpoint
CREATE TRIGGER `course_updates_archived_delete` BEFORE DELETE ON `course_updates`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = OLD.`course_id` AND `archived_at` IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_ARCHIVED');
END;
