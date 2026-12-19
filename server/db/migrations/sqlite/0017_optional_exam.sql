-- M21: the final exam becomes optional per course, and a course with the exam off gives its certificate for finishing
-- every visible lesson (decision 0057). Written by hand: drizzle-kit would rebuild `courses` for the new CHECK, and on
-- D1 a `DROP TABLE courses` acts on every table that points at it. `ADD COLUMN` takes a column CHECK instead.
--
-- Safe with the old code still live (server/AGENTS.md): the old code never reads `exam_enabled`, and it still writes
-- an `exam_try_id` on every certificate. A course the old code creates in the deploy window starts with the exam off,
-- as every new course does from now on.
--
-- 1. The switch. Default 0 (owner, Dec 19: new courses start with the exam off). Every course with at least one live
--    exam question in a live section keeps its exam.
ALTER TABLE `courses` ADD COLUMN `exam_enabled` integer DEFAULT 0 NOT NULL CONSTRAINT "courses_exam_enabled" CHECK("exam_enabled" in (0, 1));
--> statement-breakpoint
UPDATE `courses` SET `exam_enabled` = 1
WHERE EXISTS (
	SELECT 1 FROM `questions`
	INNER JOIN `sections` ON `sections`.`id` = `questions`.`section_id`
	WHERE `questions`.`course_id` = `courses`.`id` AND `questions`.`pool` = 'exam'
		AND `questions`.`removed_at` IS NULL AND `sections`.`removed_at` IS NULL
);
--> statement-breakpoint
-- 2. `certificates.exam_try_id` may be null (a certificate earned with the exam off). SQLite can't drop a NOT NULL, so
--    the table is rebuilt with every other column, CHECK, index and the composite foreign key to `exam_tries` as they
--    were (SQLite skips that key when `exam_try_id` is null). No table points at `certificates`, so dropping it acts
--    on nothing else. The name lock trigger (0010) names `certificates` in its body, and SQLite refuses to rename a
--    table while a trigger names a missing one, so it is dropped first and created again, unchanged, at the end.
DROP TRIGGER `profiles_certificate_name_locked`;
--> statement-breakpoint
CREATE TABLE `__new_certificates` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`course_id` text NOT NULL,
	`exam_try_id` text,
	`full_name` text NOT NULL,
	`course_title` text NOT NULL,
	`issued_at` integer NOT NULL,
	`name_corrected_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`exam_try_id`,`user_id`,`course_id`) REFERENCES `exam_tries`(`id`,`user_id`,`course_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "certificates_id_format" CHECK(length("__new_certificates"."id") = 22 and "__new_certificates"."id" not glob '*[^0-9A-Za-z]*'),
	CONSTRAINT "certificates_full_name_length" CHECK(length(trim("__new_certificates"."full_name")) between 1 and 100),
	CONSTRAINT "certificates_full_name_characters" CHECK("__new_certificates"."full_name" not glob '*[^A-Za-zÀ-ÖØ-öø-ķĹ-ſ'' -]*'),
	CONSTRAINT "certificates_course_title_length" CHECK(length(trim("__new_certificates"."course_title")) between 1 and 120),
	CONSTRAINT "certificates_version" CHECK("__new_certificates"."version" >= 1)
);
--> statement-breakpoint
INSERT INTO `__new_certificates`("id", "user_id", "course_id", "exam_try_id", "full_name", "course_title", "issued_at", "name_corrected_at", "version") SELECT "id", "user_id", "course_id", "exam_try_id", "full_name", "course_title", "issued_at", "name_corrected_at", "version" FROM `certificates`;
--> statement-breakpoint
DROP TABLE `certificates`;
--> statement-breakpoint
ALTER TABLE `__new_certificates` RENAME TO `certificates`;
--> statement-breakpoint
CREATE UNIQUE INDEX `certificates_one_per_course` ON `certificates` (`user_id`,`course_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `certificates_exam_try_unique` ON `certificates` (`exam_try_id`);
--> statement-breakpoint
CREATE INDEX `certificates_mine_idx` ON `certificates` (`user_id`,"issued_at" desc);
--> statement-breakpoint
-- The trigger of 0010, unchanged (see that file and decision 0029).
CREATE TRIGGER `profiles_certificate_name_locked` BEFORE UPDATE OF `certificate_name` ON `profiles`
WHEN NEW.`certificate_name` IS NOT OLD.`certificate_name`
  AND EXISTS (SELECT 1 FROM `certificates` WHERE `user_id` = OLD.`user_id`)
  AND NOT EXISTS (
    SELECT 1 FROM `certificates`
    WHERE `user_id` = OLD.`user_id` AND `name_corrected_at` IS NOT NULL AND `full_name` = NEW.`certificate_name`
  )
BEGIN
  SELECT RAISE(ABORT, 'CERTIFICATE_NAME_LOCKED');
END;
