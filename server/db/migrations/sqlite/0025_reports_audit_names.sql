-- M28: course reports, names no two authors can share, and the audit log's actor filter (decision 0078).
--
-- Written by hand from `author_profiles` on: drizzle-kit rebuilt the table to add a check, which ALTER TABLE ... ADD does
-- without copying anything.
--
-- The update fills the name key of the profiles that exist, with publicNameKey's rule (authors.rules.ts) as far as SQL
-- can: letters and digits stay, ASCII ones in lower case, ASCII marks, spaces and general punctuation go, other scripts
-- stay as they are. NFKC and lower case beyond ASCII need the code: such a name gets the code's key at its next change.
-- Two profiles with one key stop the migration; staging has one profile and production none.
--
-- Safe with the old code still live: a new table, and nullable columns it never reads. A name the old code writes in that
-- minute has no key, or its old one, until its next change; only the admin can make an author then.
CREATE TABLE `course_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`course_id` text NOT NULL,
	`reporter_user_id` text,
	`reason` text NOT NULL,
	`note` text,
	`status` text DEFAULT 'open' NOT NULL,
	`resolved_at` integer,
	`resolved_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reporter_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "course_reports_reason" CHECK("course_reports"."reason" in ('spam', 'copied', 'harmful', 'misleading', 'other')),
	CONSTRAINT "course_reports_note" CHECK("course_reports"."note" is null or (length("course_reports"."note") <= 500 and length(trim("course_reports"."note")) >= 1)),
	CONSTRAINT "course_reports_other_note" CHECK("course_reports"."reason" <> 'other' or "course_reports"."note" is not null),
	CONSTRAINT "course_reports_status" CHECK("course_reports"."status" in ('open', 'dismissed', 'actioned')),
	CONSTRAINT "course_reports_resolved" CHECK(("course_reports"."status" = 'open') = ("course_reports"."resolved_at" is null) and ("course_reports"."resolved_at" is null) = ("course_reports"."resolved_by" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `course_reports_one_open` ON `course_reports` (`course_id`,`reporter_user_id`) WHERE status = 'open';--> statement-breakpoint
CREATE INDEX `course_reports_queue_idx` ON `course_reports` (`status`,`created_at`);--> statement-breakpoint
ALTER TABLE `author_profiles` ADD `public_name_key` text CONSTRAINT "author_profiles_public_name_key" CHECK(`public_name_key` is null or length(`public_name_key`) >= 1);--> statement-breakpoint
ALTER TABLE `author_profiles` ADD `public_name_changed_at` integer;--> statement-breakpoint
UPDATE `author_profiles` SET `public_name_key` = nullif((
	WITH RECURSIVE chars(i, ch) AS (
		SELECT 1, substr(`author_profiles`.`public_name`, 1, 1)
		UNION ALL
		SELECT i + 1, substr(`author_profiles`.`public_name`, i + 1, 1) FROM chars WHERE i < length(`author_profiles`.`public_name`)
	)
	SELECT lower(group_concat(ch, '')) FROM (
		SELECT ch FROM chars WHERE ch GLOB '[0-9A-Za-z]' OR (unicode(ch) > 127 AND unicode(ch) NOT BETWEEN 8192 AND 8303) ORDER BY i
	)
), '');--> statement-breakpoint
CREATE UNIQUE INDEX `author_profiles_public_name_key_unique` ON `author_profiles` (`public_name_key`);--> statement-breakpoint
CREATE INDEX `audit_events_actor_idx` ON `audit_events` (`actor_id`,`created_at`);
