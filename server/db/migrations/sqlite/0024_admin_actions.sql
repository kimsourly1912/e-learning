-- M28: the admin's actions (decision 0068). Takedown columns on `courses`, and why an author was revoked on `user` (the
-- suspension columns are there since 0020).
--
-- Written by hand: drizzle-kit rebuilt `courses` and `user` to add the table checks. On D1 a rebuild acts on every table
-- that points at them, so it would delete every session and account (server/db/AGENTS.md). ALTER TABLE ... ADD takes a
-- check that names other columns, so the last column of each group carries it.
--
-- Safe with the old code still live: nullable columns it never reads or writes.
ALTER TABLE `courses` ADD `taken_down_at` integer;--> statement-breakpoint
ALTER TABLE `courses` ADD `takedown_reason` text;--> statement-breakpoint
ALTER TABLE `courses` ADD `taken_down_by` text CONSTRAINT "courses_takedown" CHECK((`taken_down_at` is null and `takedown_reason` is null and `taken_down_by` is null) or (`taken_down_at` is not null and `takedown_reason` is not null and `taken_down_by` is not null and length(trim(`takedown_reason`)) between 1 and 500));--> statement-breakpoint
ALTER TABLE `user` ADD `author_revoked_reason` text CONSTRAINT "user_author_revoked_reason" CHECK(`author_revoked_reason` is null or (`author_status` = 'revoked' and length(trim(`author_revoked_reason`)) between 1 and 500));
