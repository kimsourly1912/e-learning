CREATE TABLE `course_progress` (
	`user_id` text NOT NULL,
	`course_id` text NOT NULL,
	`started_at` integer NOT NULL,
	`last_lesson_id` text,
	`last_activity_at` integer NOT NULL,
	`completed_at` integer,
	PRIMARY KEY(`user_id`, `course_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`last_lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `course_progress_mine_idx` ON `course_progress` (`user_id`,"last_activity_at" desc);--> statement-breakpoint
CREATE INDEX `course_progress_course_idx` ON `course_progress` (`course_id`);--> statement-breakpoint
CREATE TABLE `lesson_progress` (
	`user_id` text NOT NULL,
	`course_id` text NOT NULL,
	`lesson_id` text NOT NULL,
	`video_position_seconds` integer DEFAULT 0 NOT NULL,
	`last_beat_at` integer,
	`completed_at` integer,
	`completed_via` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `lesson_id`),
	FOREIGN KEY (`user_id`,`course_id`) REFERENCES `course_progress`(`user_id`,`course_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`course_id`,`lesson_id`) REFERENCES `lessons`(`course_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "lesson_progress_position" CHECK("lesson_progress"."video_position_seconds" >= 0),
	CONSTRAINT "lesson_progress_completed_via" CHECK("lesson_progress"."completed_via" is null or "lesson_progress"."completed_via" in ('video', 'document', 'quiz', 'carryover')),
	CONSTRAINT "lesson_progress_completed" CHECK(("lesson_progress"."completed_at" is null) = ("lesson_progress"."completed_via" is null))
);
--> statement-breakpoint
CREATE INDEX `lesson_progress_course_idx` ON `lesson_progress` (`user_id`,`course_id`);--> statement-breakpoint
CREATE INDEX `lesson_progress_done_idx` ON `lesson_progress` (`lesson_id`) WHERE "lesson_progress"."completed_at" is not null;