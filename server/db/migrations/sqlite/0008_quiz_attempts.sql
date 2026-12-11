CREATE TABLE `quiz_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`course_id` text NOT NULL,
	`lesson_id` text NOT NULL,
	`answers_json` text NOT NULL,
	`correct_count` integer NOT NULL,
	`question_count` integer NOT NULL,
	`score_percent` integer NOT NULL,
	`passed` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`course_id`,`lesson_id`) REFERENCES `lessons`(`course_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "quiz_attempts_answers_json" CHECK(json_valid("quiz_attempts"."answers_json")),
	CONSTRAINT "quiz_attempts_counts" CHECK("quiz_attempts"."question_count" > 0 and "quiz_attempts"."correct_count" between 0 and "quiz_attempts"."question_count"),
	CONSTRAINT "quiz_attempts_score" CHECK("quiz_attempts"."score_percent" = ("quiz_attempts"."correct_count" * 100) / "quiz_attempts"."question_count"),
	CONSTRAINT "quiz_attempts_passed" CHECK("quiz_attempts"."passed" = ("quiz_attempts"."correct_count" * 100 >= "quiz_attempts"."question_count" * 70))
);
--> statement-breakpoint
CREATE INDEX `quiz_attempts_mine_idx` ON `quiz_attempts` (`user_id`,`lesson_id`,`created_at`);