CREATE TABLE `learner_stats` (
	`user_id` text PRIMARY KEY NOT NULL,
	`total_points` integer DEFAULT 0 NOT NULL,
	`total_reached_at` integer NOT NULL,
	`current_streak` integer DEFAULT 0 NOT NULL,
	`longest_streak` integer DEFAULT 0 NOT NULL,
	`last_active_date` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "learner_stats_total_points" CHECK("learner_stats"."total_points" >= 0),
	CONSTRAINT "learner_stats_streaks" CHECK("learner_stats"."longest_streak" >= "learner_stats"."current_streak" and "learner_stats"."current_streak" >= 0)
);
--> statement-breakpoint
CREATE INDEX `learner_stats_board_idx` ON `learner_stats` ("total_points" desc,`total_reached_at`);--> statement-breakpoint
CREATE TABLE `point_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`reason` text NOT NULL,
	`item_key` text NOT NULL,
	`points` integer NOT NULL,
	`local_date` text NOT NULL,
	`week_start` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "point_events_reason" CHECK("point_events"."reason" in ('lesson_done', 'quiz_first_pass', 'course_done', 'streak_day')),
	CONSTRAINT "point_events_points" CHECK("point_events"."points" between 1 and 1000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `point_events_once_unique` ON `point_events` (`user_id`,`reason`,`item_key`);--> statement-breakpoint
CREATE INDEX `point_events_mine_idx` ON `point_events` (`user_id`,"created_at" desc);--> statement-breakpoint
CREATE TABLE `user_badges` (
	`user_id` text NOT NULL,
	`badge` text NOT NULL,
	`awarded_at` integer NOT NULL,
	`week_start` text,
	PRIMARY KEY(`user_id`, `badge`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "user_badges_badge" CHECK("user_badges"."badge" in ('first_lesson', 'first_course', 'streak_7', 'streak_30', 'courses_5', 'weekly_top_10')),
	CONSTRAINT "user_badges_week_start" CHECK(("user_badges"."badge" = 'weekly_top_10') = ("user_badges"."week_start" is not null))
);
--> statement-breakpoint
CREATE TABLE `weekly_points` (
	`user_id` text NOT NULL,
	`week_start` text NOT NULL,
	`points` integer NOT NULL,
	`reached_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `week_start`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "weekly_points_points" CHECK("weekly_points"."points" >= 0)
);
--> statement-breakpoint
CREATE INDEX `weekly_points_board_idx` ON `weekly_points` (`week_start`,"points" desc,`reached_at`);