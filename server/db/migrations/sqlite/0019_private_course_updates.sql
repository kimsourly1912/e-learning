-- M23: private updates for courses that have left draft (decision 0059). One open update per course: its own course
-- details and its own copy of the live sections, lessons and questions, with the same ids. Learners read the live
-- tables only; publish applies the update to them in one batch and deletes it.
--
-- Safe with the old code still live (server/AGENTS.md): new tables no old code reads, and triggers on the live tables
-- that fire only while a course has a course_updates row, which only the new code makes.
CREATE TABLE `course_updates` (
	`course_id` text PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`base_version` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`applying` integer DEFAULT 0 NOT NULL,
	`title` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`cover_key` text,
	`category_id` text,
	`exam_enabled` integer DEFAULT false NOT NULL,
	`exam_questions_per_try` integer DEFAULT 20 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "course_updates_title_length" CHECK(length(trim("course_updates"."title")) between 1 and 120),
	CONSTRAINT "course_updates_exam_questions_per_try" CHECK("course_updates"."exam_questions_per_try" >= 10),
	CONSTRAINT "course_updates_exam_enabled" CHECK("course_updates"."exam_enabled" in (0, 1)),
	CONSTRAINT "course_updates_applying" CHECK("course_updates"."applying" in (0, 1)),
	CONSTRAINT "course_updates_has_category" CHECK("course_updates"."category_id" is not null),
	CONSTRAINT "course_updates_version" CHECK("course_updates"."version" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `course_updates_id_unique` ON `course_updates` (`id`);--> statement-breakpoint
CREATE TABLE `update_lessons` (
	`id` text PRIMARY KEY NOT NULL,
	`course_id` text NOT NULL,
	`section_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`duration_seconds` integer NOT NULL,
	`video_source` text,
	`video_ref` text,
	`slug` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`document_body` text,
	`pdf_key` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`course_id`,`section_id`) REFERENCES `update_sections`(`course_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "update_lessons_type" CHECK("update_lessons"."type" in ('video', 'document', 'quiz')),
	CONSTRAINT "update_lessons_title_length" CHECK(length(trim("update_lessons"."title")) between 1 and 120),
	CONSTRAINT "update_lessons_duration_seconds" CHECK("update_lessons"."duration_seconds" > 0),
	CONSTRAINT "update_lessons_video_source" CHECK("update_lessons"."video_source" is null or "update_lessons"."video_source" in ('youtube', 'vimeo', 'stream')),
	CONSTRAINT "update_lessons_video_fields" CHECK(("update_lessons"."type" = 'video') = ("update_lessons"."video_source" is not null and "update_lessons"."video_ref" is not null)),
	CONSTRAINT "update_lessons_document_fields" CHECK(("update_lessons"."type" = 'document') = ("update_lessons"."document_body" is not null)),
	CONSTRAINT "update_lessons_document_body_length" CHECK("update_lessons"."document_body" is null or length("update_lessons"."document_body") <= 100000),
	CONSTRAINT "update_lessons_slug_format" CHECK(length("update_lessons"."slug") between 1 and 80 and "update_lessons"."slug" not glob '*[^a-z0-9-]*' and "update_lessons"."slug" not like '-%' and "update_lessons"."slug" not like '%-' and "update_lessons"."slug" not like '%--%'),
	CONSTRAINT "update_lessons_description_length" CHECK(length("update_lessons"."description") <= 160),
	CONSTRAINT "update_lessons_pdf_document_only" CHECK("update_lessons"."pdf_key" is null or "update_lessons"."type" = 'document'),
	CONSTRAINT "update_lessons_version" CHECK("update_lessons"."version" >= 1)
);
--> statement-breakpoint
CREATE INDEX `update_lessons_section_sort_idx` ON `update_lessons` (`section_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `update_lessons_course_idx` ON `update_lessons` (`course_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `update_lessons_course_id_unique` ON `update_lessons` (`course_id`,`id`);--> statement-breakpoint
CREATE TABLE `update_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`course_id` text NOT NULL,
	`pool` text NOT NULL,
	`lesson_id` text,
	`section_id` text,
	`type` text NOT NULL,
	`prompt` text NOT NULL,
	`content_json` text NOT NULL,
	`answer_key_json` text NOT NULL,
	`explanation` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`course_id`,`lesson_id`) REFERENCES `update_lessons`(`course_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`course_id`,`section_id`) REFERENCES `update_sections`(`course_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "update_questions_pool" CHECK("update_questions"."pool" in ('lesson', 'exam')),
	CONSTRAINT "update_questions_pool_parent" CHECK(("update_questions"."pool" = 'lesson' and "update_questions"."lesson_id" is not null and "update_questions"."section_id" is null) or ("update_questions"."pool" = 'exam' and "update_questions"."lesson_id" is null and "update_questions"."section_id" is not null)),
	CONSTRAINT "update_questions_type" CHECK("update_questions"."type" in ('single', 'multi', 'true_false', 'fill_blank', 'matching', 'ordering')),
	CONSTRAINT "update_questions_prompt_length" CHECK(length(trim("update_questions"."prompt")) between 1 and 1000),
	CONSTRAINT "update_questions_content_json" CHECK(json_valid("update_questions"."content_json")),
	CONSTRAINT "update_questions_answer_key_json" CHECK(json_valid("update_questions"."answer_key_json")),
	CONSTRAINT "update_questions_exam_no_explanation" CHECK("update_questions"."explanation" is null or "update_questions"."pool" = 'lesson'),
	CONSTRAINT "update_questions_version" CHECK("update_questions"."version" >= 1)
);
--> statement-breakpoint
CREATE INDEX `update_questions_lesson_idx` ON `update_questions` (`lesson_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `update_questions_exam_pool_idx` ON `update_questions` (`course_id`,`section_id`) WHERE "update_questions"."pool" = 'exam';--> statement-breakpoint
CREATE TABLE `update_sections` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`course_id` text NOT NULL,
	FOREIGN KEY (`course_id`) REFERENCES `course_updates`(`course_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "update_sections_title_length" CHECK(length(trim("update_sections"."title")) between 1 and 120),
	CONSTRAINT "update_sections_version" CHECK("update_sections"."version" >= 1)
);
--> statement-breakpoint
CREATE INDEX `update_sections_course_sort_idx` ON `update_sections` (`course_id`,`sort_order`);--> statement-breakpoint
CREATE UNIQUE INDEX `update_sections_course_id_unique` ON `update_sections` (`course_id`,`id`);--> statement-breakpoint

-- Every change to an update row moves the update's version on, so a review describes one exact state and any later
-- save needs a new review (decision 0050). changes() counts only the outer statement, so batch guards are unaffected.
CREATE TRIGGER `update_sections_bump_on_insert` AFTER INSERT ON `update_sections`
BEGIN
	UPDATE `course_updates` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `course_id` = NEW.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `update_sections_bump_on_update` AFTER UPDATE ON `update_sections`
BEGIN
	UPDATE `course_updates` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `course_id` = NEW.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `update_sections_bump_on_delete` AFTER DELETE ON `update_sections`
BEGIN
	UPDATE `course_updates` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `course_id` = OLD.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `update_lessons_bump_on_insert` AFTER INSERT ON `update_lessons`
BEGIN
	UPDATE `course_updates` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `course_id` = NEW.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `update_lessons_bump_on_update` AFTER UPDATE ON `update_lessons`
BEGIN
	UPDATE `course_updates` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `course_id` = NEW.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `update_lessons_bump_on_delete` AFTER DELETE ON `update_lessons`
BEGIN
	UPDATE `course_updates` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `course_id` = OLD.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `update_questions_bump_on_insert` AFTER INSERT ON `update_questions`
BEGIN
	UPDATE `course_updates` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `course_id` = NEW.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `update_questions_bump_on_update` AFTER UPDATE ON `update_questions`
BEGIN
	UPDATE `course_updates` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `course_id` = NEW.`course_id`;
END;--> statement-breakpoint
CREATE TRIGGER `update_questions_bump_on_delete` AFTER DELETE ON `update_questions`
BEGIN
	UPDATE `course_updates` SET `version` = `version` + 1, `updated_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE `course_id` = OLD.`course_id`;
END;--> statement-breakpoint

-- No direct live saves while an update is open (owner, Dec 19): an insert or update of live content raises unless the
-- update is being applied (applying = 1 only inside the publish batch). Deletes are not guarded: a course that has left
-- draft only soft-removes, and only through publish.
CREATE TRIGGER `sections_no_live_write_during_update_insert` BEFORE INSERT ON `sections`
WHEN EXISTS (SELECT 1 FROM `course_updates` WHERE `course_id` = NEW.`course_id` AND `applying` = 0)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_UPDATE_OPEN');
END;--> statement-breakpoint
CREATE TRIGGER `sections_no_live_write_during_update_update` BEFORE UPDATE ON `sections`
WHEN EXISTS (SELECT 1 FROM `course_updates` WHERE `course_id` = NEW.`course_id` AND `applying` = 0)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_UPDATE_OPEN');
END;--> statement-breakpoint
CREATE TRIGGER `lessons_no_live_write_during_update_insert` BEFORE INSERT ON `lessons`
WHEN EXISTS (SELECT 1 FROM `course_updates` WHERE `course_id` = NEW.`course_id` AND `applying` = 0)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_UPDATE_OPEN');
END;--> statement-breakpoint
CREATE TRIGGER `lessons_no_live_write_during_update_update` BEFORE UPDATE ON `lessons`
WHEN EXISTS (SELECT 1 FROM `course_updates` WHERE `course_id` = NEW.`course_id` AND `applying` = 0)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_UPDATE_OPEN');
END;--> statement-breakpoint
CREATE TRIGGER `questions_no_live_write_during_update_insert` BEFORE INSERT ON `questions`
WHEN EXISTS (SELECT 1 FROM `course_updates` WHERE `course_id` = NEW.`course_id` AND `applying` = 0)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_UPDATE_OPEN');
END;--> statement-breakpoint
CREATE TRIGGER `questions_no_live_write_during_update_update` BEFORE UPDATE ON `questions`
WHEN EXISTS (SELECT 1 FROM `course_updates` WHERE `course_id` = NEW.`course_id` AND `applying` = 0)
BEGIN
	SELECT RAISE(ABORT, 'COURSE_UPDATE_OPEN');
END;
