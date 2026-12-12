CREATE TABLE `certificates` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`course_id` text NOT NULL,
	`exam_try_id` text NOT NULL,
	`full_name` text NOT NULL,
	`course_title` text NOT NULL,
	`issued_at` integer NOT NULL,
	`name_corrected_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`exam_try_id`,`user_id`,`course_id`) REFERENCES `exam_tries`(`id`,`user_id`,`course_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "certificates_id_format" CHECK(length("certificates"."id") = 22 and "certificates"."id" not glob '*[^0-9A-Za-z]*'),
	CONSTRAINT "certificates_full_name_length" CHECK(length(trim("certificates"."full_name")) between 1 and 100),
	CONSTRAINT "certificates_full_name_characters" CHECK("certificates"."full_name" not glob '*[^A-Za-zÀ-ÖØ-öø-ķĹ-ſ'' -]*'),
	CONSTRAINT "certificates_course_title_length" CHECK(length(trim("certificates"."course_title")) between 1 and 120),
	CONSTRAINT "certificates_version" CHECK("certificates"."version" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `certificates_one_per_course` ON `certificates` (`user_id`,`course_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `certificates_exam_try_unique` ON `certificates` (`exam_try_id`);--> statement-breakpoint
CREATE INDEX `certificates_mine_idx` ON `certificates` (`user_id`,"issued_at" desc);--> statement-breakpoint
CREATE TABLE `exam_tries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`course_id` text NOT NULL,
	`try_number` integer NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`question_count` integer NOT NULL,
	`pass_percent` integer NOT NULL,
	`started_at` integer NOT NULL,
	`deadline_at` integer NOT NULL,
	`closed_at` integer,
	`closed_by` text,
	`correct_count` integer,
	`score_percent` integer,
	`section_scores_json` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "exam_tries_try_number" CHECK("exam_tries"."try_number" >= 1),
	CONSTRAINT "exam_tries_status" CHECK("exam_tries"."status" in ('open', 'passed', 'failed')),
	CONSTRAINT "exam_tries_closed_by" CHECK("exam_tries"."closed_by" is null or "exam_tries"."closed_by" in ('submit', 'deadline')),
	CONSTRAINT "exam_tries_question_count" CHECK("exam_tries"."question_count" between 1 and 100),
	CONSTRAINT "exam_tries_pass_percent" CHECK("exam_tries"."pass_percent" between 1 and 100),
	CONSTRAINT "exam_tries_deadline" CHECK("exam_tries"."deadline_at" > "exam_tries"."started_at"),
	CONSTRAINT "exam_tries_open" CHECK(("exam_tries"."status" = 'open') = ("exam_tries"."closed_at" is null)),
	CONSTRAINT "exam_tries_closed" CHECK("exam_tries"."status" = 'open' or ("exam_tries"."closed_by" is not null and "exam_tries"."correct_count" is not null and "exam_tries"."score_percent" is not null and "exam_tries"."section_scores_json" is not null)),
	CONSTRAINT "exam_tries_correct_count" CHECK("exam_tries"."correct_count" is null or "exam_tries"."correct_count" between 0 and "exam_tries"."question_count"),
	CONSTRAINT "exam_tries_score" CHECK("exam_tries"."score_percent" is null or "exam_tries"."score_percent" = ("exam_tries"."correct_count" * 100) / "exam_tries"."question_count"),
	CONSTRAINT "exam_tries_passed" CHECK("exam_tries"."status" = 'open' or ("exam_tries"."status" = 'passed') = ("exam_tries"."correct_count" * 100 >= "exam_tries"."question_count" * "exam_tries"."pass_percent")),
	CONSTRAINT "exam_tries_section_scores_json" CHECK("exam_tries"."section_scores_json" is null or json_valid("exam_tries"."section_scores_json"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `exam_tries_number_unique` ON `exam_tries` (`user_id`,`course_id`,`try_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `exam_tries_one_open` ON `exam_tries` (`user_id`,`course_id`) WHERE "exam_tries"."status" = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX `exam_tries_one_pass` ON `exam_tries` (`user_id`,`course_id`) WHERE "exam_tries"."status" = 'passed';--> statement-breakpoint
CREATE INDEX `exam_tries_sweep_idx` ON `exam_tries` (`deadline_at`) WHERE "exam_tries"."status" = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX `exam_tries_owner_unique` ON `exam_tries` (`id`,`user_id`,`course_id`);--> statement-breakpoint
CREATE TABLE `exam_try_questions` (
	`try_id` text NOT NULL,
	`position` integer NOT NULL,
	`question_id` text NOT NULL,
	`section_id` text NOT NULL,
	`content_json` text NOT NULL,
	`answer_key_json` text NOT NULL,
	`answer_json` text,
	`answered_at` integer,
	`is_correct` integer,
	PRIMARY KEY(`try_id`, `position`),
	FOREIGN KEY (`try_id`) REFERENCES `exam_tries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`section_id`) REFERENCES `sections`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "exam_try_questions_position" CHECK("exam_try_questions"."position" between 1 and 100),
	CONSTRAINT "exam_try_questions_content_json" CHECK(json_valid("exam_try_questions"."content_json")),
	CONSTRAINT "exam_try_questions_answer_key_json" CHECK(json_valid("exam_try_questions"."answer_key_json")),
	CONSTRAINT "exam_try_questions_answer_json" CHECK("exam_try_questions"."answer_json" is null or json_valid("exam_try_questions"."answer_json")),
	CONSTRAINT "exam_try_questions_answered" CHECK(("exam_try_questions"."answer_json" is null) = ("exam_try_questions"."answered_at" is null)),
	CONSTRAINT "exam_try_questions_is_correct" CHECK("exam_try_questions"."is_correct" is null or "exam_try_questions"."is_correct" in (0, 1))
);
--> statement-breakpoint
CREATE INDEX `exam_try_questions_question_idx` ON `exam_try_questions` (`question_id`);--> statement-breakpoint
CREATE INDEX `exam_try_questions_section_idx` ON `exam_try_questions` (`section_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `exam_try_questions_question_unique` ON `exam_try_questions` (`try_id`,`question_id`);