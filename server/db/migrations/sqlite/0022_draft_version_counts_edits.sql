-- A draft's version counts every edit (decision 0072). Before this, saving, adding, moving or removing a section, lesson
-- or question in a draft left courses.version alone, so a course file sent with the version from before the edit was
-- accepted and deleted it.
--
-- Safe with the old code still live (server/db/AGENTS.md): two nullable columns no old code reads, and triggers that only
-- make a version move on sooner. The old code answers a replace of a draft with a version that is now too low, so the next
-- replace with it gets one false 409 VERSION_CONFLICT; nothing is lost.
--
-- file_version: the version right after the last course file was saved. Null means no file was ever saved there.
ALTER TABLE `course_updates` ADD `file_version` integer;--> statement-breakpoint
ALTER TABLE `courses` ADD `file_version` integer;--> statement-breakpoint

-- The same rule as update_*_bump_on_* (0019), for drafts only: publishing an update writes the live rows of a course that
-- has left draft, and must not move its version here. changes() counts only the outer statement, so batch guards are
-- unaffected. When a draft is deleted its row is already gone when the cascade removes its content: nothing to move.
CREATE TRIGGER `sections_bump_draft_on_insert` AFTER INSERT ON `sections`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `status` = 'draft')
BEGIN
	UPDATE `courses` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `id` = NEW.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `sections_bump_draft_on_update` AFTER UPDATE ON `sections`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `status` = 'draft')
BEGIN
	UPDATE `courses` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `id` = NEW.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `sections_bump_draft_on_delete` AFTER DELETE ON `sections`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = OLD.`course_id` AND `status` = 'draft')
BEGIN
	UPDATE `courses` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `id` = OLD.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `lessons_bump_draft_on_insert` AFTER INSERT ON `lessons`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `status` = 'draft')
BEGIN
	UPDATE `courses` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `id` = NEW.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `lessons_bump_draft_on_update` AFTER UPDATE ON `lessons`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `status` = 'draft')
BEGIN
	UPDATE `courses` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `id` = NEW.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `lessons_bump_draft_on_delete` AFTER DELETE ON `lessons`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = OLD.`course_id` AND `status` = 'draft')
BEGIN
	UPDATE `courses` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `id` = OLD.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `questions_bump_draft_on_insert` AFTER INSERT ON `questions`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `status` = 'draft')
BEGIN
	UPDATE `courses` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `id` = NEW.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `questions_bump_draft_on_update` AFTER UPDATE ON `questions`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = NEW.`course_id` AND `status` = 'draft')
BEGIN
	UPDATE `courses` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `id` = NEW.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `questions_bump_draft_on_delete` AFTER DELETE ON `questions`
WHEN EXISTS (SELECT 1 FROM `courses` WHERE `id` = OLD.`course_id` AND `status` = 'draft')
BEGIN
	UPDATE `courses` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `id` = OLD.`course_id`;
END;
