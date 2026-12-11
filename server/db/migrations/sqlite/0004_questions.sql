CREATE TABLE `questions` (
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
	`removed_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`course_id`,`lesson_id`) REFERENCES `lessons`(`course_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`course_id`,`section_id`) REFERENCES `sections`(`course_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "questions_pool" CHECK("questions"."pool" in ('lesson', 'exam')),
	CONSTRAINT "questions_pool_parent" CHECK(("questions"."pool" = 'lesson' and "questions"."lesson_id" is not null and "questions"."section_id" is null) or ("questions"."pool" = 'exam' and "questions"."lesson_id" is null and "questions"."section_id" is not null)),
	CONSTRAINT "questions_type" CHECK("questions"."type" in ('single', 'multi', 'true_false', 'fill_blank', 'matching', 'ordering')),
	CONSTRAINT "questions_prompt_length" CHECK(length(trim("questions"."prompt")) between 1 and 1000),
	CONSTRAINT "questions_content_json" CHECK(json_valid("questions"."content_json")),
	CONSTRAINT "questions_answer_key_json" CHECK(json_valid("questions"."answer_key_json")),
	CONSTRAINT "questions_exam_no_explanation" CHECK("questions"."explanation" is null or "questions"."pool" = 'lesson'),
	CONSTRAINT "questions_version" CHECK("questions"."version" >= 1)
);
--> statement-breakpoint
CREATE INDEX `questions_lesson_idx` ON `questions` (`lesson_id`,`sort_order`) WHERE "questions"."removed_at" is null;--> statement-breakpoint
CREATE INDEX `questions_exam_pool_idx` ON `questions` (`course_id`,`section_id`) WHERE "questions"."pool" = 'exam' and "questions"."removed_at" is null;