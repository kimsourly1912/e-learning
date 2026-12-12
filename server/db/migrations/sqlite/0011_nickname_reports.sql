CREATE TABLE `nickname_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`reported_user_id` text NOT NULL,
	`reporter_user_id` text,
	`nickname` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` integer NOT NULL,
	`resolved_at` integer,
	FOREIGN KEY (`reported_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reporter_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "nickname_reports_status" CHECK("nickname_reports"."status" in ('open', 'dismissed', 'actioned')),
	CONSTRAINT "nickname_reports_resolved" CHECK(("nickname_reports"."status" = 'open') = ("nickname_reports"."resolved_at" is null)),
	CONSTRAINT "nickname_reports_nickname" CHECK(length("nickname_reports"."nickname") between 3 and 20),
	CONSTRAINT "nickname_reports_not_self" CHECK("nickname_reports"."reporter_user_id" is null or "nickname_reports"."reporter_user_id" <> "nickname_reports"."reported_user_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `nickname_reports_once_unique` ON `nickname_reports` (`reporter_user_id`,`reported_user_id`,`nickname`);--> statement-breakpoint
CREATE INDEX `nickname_reports_queue_idx` ON `nickname_reports` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `nickname_reports_reported_idx` ON `nickname_reports` (`reported_user_id`,`nickname`);