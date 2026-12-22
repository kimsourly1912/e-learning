-- M27: many authors (decision 0067). Every course gets an owner; admin and author flags on `user`; applications and
-- author profiles.
--
-- Written by hand, where drizzle-kit's output would lose data or fail:
-- - it rebuilt `user` to drop `is_author`. DROP TABLE `user` acts on every table that points at it, so it would delete
--   every session and account. The column stays, unused (a table CHECK names it, so DROP COLUMN is refused too).
-- - it added `courses.owner_id` as NOT NULL, which SQLite refuses on a table with rows. The column is nullable and two
--   triggers refuse a null, so `courses` needs no rebuild either.
--
-- With the old code still live (server/AGENTS.md): everything works but creating or importing a course, which the
-- owner trigger refuses until the new code is up (accepted in decision 0067).

-- First, before any change: if courses exist, exactly one author must exist to own them. batch_guard (migration 0001)
-- aborts when the two numbers differ.
INSERT INTO `batch_guard` (`name`, `expected`, `actual`)
SELECT 'one_author_owns_the_courses', 1, (SELECT count(*) FROM `user` WHERE `is_author` = 1)
WHERE EXISTS (SELECT 1 FROM `courses`);
--> statement-breakpoint
CREATE TABLE `author_applications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`public_name` text NOT NULL,
	`teaches` text NOT NULL,
	`sample_url` text,
	`decided_by` text,
	`decided_at` integer,
	`decision_reason` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "author_applications_status" CHECK("author_applications"."status" in ('pending', 'approved', 'rejected', 'withdrawn')),
	CONSTRAINT "author_applications_public_name" CHECK(length(trim("author_applications"."public_name")) between 2 and 50),
	CONSTRAINT "author_applications_teaches" CHECK(length(trim("author_applications"."teaches")) between 1 and 500),
	CONSTRAINT "author_applications_sample_url" CHECK("author_applications"."sample_url" is null or (length("author_applications"."sample_url") <= 300 and "author_applications"."sample_url" glob 'https://?*')),
	CONSTRAINT "author_applications_decided" CHECK(("author_applications"."status" in ('approved', 'rejected')) = ("author_applications"."decided_at" is not null) and ("author_applications"."decided_at" is null) = ("author_applications"."decided_by" is null) and ("author_applications"."decided_at" is not null or "author_applications"."decision_reason" is null)),
	CONSTRAINT "author_applications_rejected_reason" CHECK("author_applications"."status" <> 'rejected' or ("author_applications"."decision_reason" is not null and length(trim("author_applications"."decision_reason")) between 1 and 500)),
	CONSTRAINT "author_applications_version" CHECK("author_applications"."version" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `author_applications_one_pending` ON `author_applications` (`user_id`) WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX `author_applications_user_idx` ON `author_applications` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `author_applications_queue_idx` ON `author_applications` (`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `author_profiles` (
	`user_id` text PRIMARY KEY NOT NULL,
	`public_name` text NOT NULL,
	`bio` text DEFAULT '' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "author_profiles_public_name" CHECK(length(trim("author_profiles"."public_name")) between 2 and 50),
	CONSTRAINT "author_profiles_bio" CHECK(length("author_profiles"."bio") <= 500),
	CONSTRAINT "author_profiles_version" CHECK("author_profiles"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE `user` ADD `is_admin` integer DEFAULT 0 NOT NULL CONSTRAINT "user_is_admin" CHECK(`is_admin` in (0, 1));--> statement-breakpoint
ALTER TABLE `user` ADD `author_status` text DEFAULT 'none' NOT NULL CONSTRAINT "user_author_status" CHECK(`author_status` in ('none', 'active', 'revoked'));--> statement-breakpoint
ALTER TABLE `user` ADD `suspended_at` integer;--> statement-breakpoint
ALTER TABLE `user` ADD `suspended_reason` text;--> statement-breakpoint
ALTER TABLE `user` ADD `suspended_by` text CONSTRAINT "user_suspension" CHECK((`suspended_at` is null and `suspended_reason` is null and `suspended_by` is null) or (`suspended_at` is not null and `suspended_by` is not null));--> statement-breakpoint
ALTER TABLE `courses` ADD `owner_id` text REFERENCES `user`(`id`) ON DELETE restrict;--> statement-breakpoint
CREATE INDEX `courses_owner_idx` ON `courses` (`owner_id`,`status`);--> statement-breakpoint
-- Today's data. With no courses and not exactly one author, nobody is moved: the owner uses `pnpm admin:grant`.
UPDATE `user` SET `is_admin` = 1, `author_status` = 'active'
WHERE `is_author` = 1 AND (SELECT count(*) FROM `user` WHERE `is_author` = 1) = 1;
--> statement-breakpoint
INSERT INTO `author_profiles` (`user_id`, `public_name`, `updated_at`)
SELECT `id`, CASE WHEN length(trim(`name`)) >= 2 THEN trim(substr(trim(`name`), 1, 50)) ELSE 'Author' END, unixepoch() * 1000
FROM `user` WHERE `author_status` = 'active';
--> statement-breakpoint
UPDATE `courses` SET `owner_id` = (SELECT `id` FROM `user` WHERE `author_status` = 'active');
--> statement-breakpoint
CREATE TRIGGER `courses_owner_required_insert` BEFORE INSERT ON `courses`
WHEN NEW.`owner_id` IS NULL
BEGIN
  SELECT RAISE(ABORT, 'COURSE_OWNER_REQUIRED');
END;
--> statement-breakpoint
CREATE TRIGGER `courses_owner_required_update` BEFORE UPDATE OF `owner_id` ON `courses`
WHEN NEW.`owner_id` IS NULL
BEGIN
  SELECT RAISE(ABORT, 'COURSE_OWNER_REQUIRED');
END;
