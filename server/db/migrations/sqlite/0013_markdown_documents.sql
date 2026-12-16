-- M15: document lessons hold Markdown (decision 0046), and every lesson gets a slug, a slug lock and a description.
-- Written by hand, not generated (docs/markdown-lessons.md, "Changed by the spike" items 6 and 10).
--
-- Why 6 tables: SQLite can't change a CHECK, so `lessons` is rebuilt. On D1, `DROP TABLE lessons` deletes its rows
-- first and the foreign keys act on that (RESTRICT fails at once, CASCADE would delete every question; D1 ignores
-- `PRAGMA foreign_keys = OFF`). So the whole chain that points at `lessons` is rebuilt together: new tables are
-- created and filled parents first, the old ones dropped children first, then the new ones renamed. Renaming
-- `__new_lessons` also renames it inside the other new tables' foreign keys and CHECKs. Every row, key, CHECK and
-- index is kept; `lessons` gains `slug`, `slug_locked_at` and `description`, and `document_body` holds Markdown.
--
-- The values: the converted Markdown and the slugs come from JavaScript (server/features/courses/
-- tiptap-markdown.rules.ts and shared/courses.ts), so they are written in below as literal values by
-- `pnpm db:m15-values staging` (server/db/m15-values-cli.ts) just before the merge. Production had no database yet
-- (an empty one passes, see below), so the block holds staging's rows, keyed by lesson id. The batch_guard row stops the
-- migration (and D1 rolls it back) unless every lesson of this database has a values row and every document lesson's
-- version still matches the one its Markdown was built from. On a failure: run the script again and redeploy.
-- An empty database (local dev, e2e) passes with any block.
CREATE TABLE `_m15_lesson_values` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer NOT NULL,
	`slug` text NOT NULL,
	`markdown` text
);
--> statement-breakpoint
-- m15-values:begin
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6896-7555-9a14-918a473aedd9', 1, 'welcome-to-the-course', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6899-702c-ab53-43e176b90bf6', 2, 'your-first-html-page', '## What is HTML?

HTML describes what is on a page: headings, text, links, images and forms. The browser reads it and draws the page.

```html
<!doctype html>
<html>
  <body>
    <h1>Hello</h1>
    <p>My first page.</p>
  </body>
</html>
```

## Tags you will use most

- h1 to h6 for headings
- p for a paragraph
- a for a link
- img for an image
- ul, ol and li for lists
');
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-689c-701b-9244-a36e2ee25004', 1, 'check-html', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-68b4-7480-bbe6-4e6e4b039f5e', 1, 'colors-and-layout', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-68b5-7650-8d94-b609f1cab56d', 2, 'selectors-and-the-box-model', '## Selectors

A CSS rule picks elements with a selector, then sets their properties.

```css
.card {
  padding: 16px;
  border: 1px solid #ddd;
  color: #222;
}
```

## The box model

- content: the text or image
- padding: space inside the border
- border: the line around the box
- margin: space outside the border
');
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-68b7-76bd-9123-5ce5f4a16907', 1, 'check-css', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-68c6-7477-b5fd-1430ff128b48', 1, 'making-a-page-react', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-68c7-744d-949a-c2a5962dfdee', 2, 'variables-and-events', '## A click handler

JavaScript can listen for what the visitor does and change the page.

```js
const button = document.querySelector("button");
let count = 0;
button.addEventListener("click", () => {
  count += 1;
  button.textContent = `Clicked ${count} times`;
});
```

- const: a name you don''t reassign
- let: a name you can change
- addEventListener: run code when something happens
');
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-68c8-7444-8078-f12c4ed10e26', 2, 'check-javascript', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-68e0-719d-9373-01508e4045a8', 1, 'what-is-a-database', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-68e1-74c1-aa7a-e9fc5570520d', 2, 'rows-columns-and-keys', '## Rows, columns and keys

A table stores rows. Each row has the same columns.

A primary key gives every row its own id, so you can point at it from other tables.
');
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-68e3-7576-a300-da470527c9cd', 1, 'check-tables', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-68f7-7756-bad6-ac8abda2196d', 1, 'joining-two-tables', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-68f8-7249-ac32-87a0192876b3', 2, 'group-by-in-plain-words', '## GROUP BY in plain words

GROUP BY puts rows with the same value together.

Then COUNT, SUM or AVG gives one number per group.
');
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-68fa-7295-92a5-7cc942c07363', 1, 'check-joins', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6912-74c4-8a91-169f1ab24db9', 1, 'why-version-control', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6912-74c4-8a91-1c92ce86b631', 2, 'add-commit-log', '## add, commit, log

git add picks the changes to save.

git commit saves them with a message. git log shows the history.
');
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6914-75b3-9bc9-489001f7c74b', 1, 'check-commits', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6926-7033-9bca-d8828d523743', 1, 'branches-in-practice', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6927-7241-aebe-d7ff0321cf96', 2, 'pull-requests', '## Pull requests

A pull request asks to merge one branch into another.

Others can review the changes and leave comments before the merge.
');
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6929-762c-b54e-b240012625d6', 1, 'check-branches', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6940-708e-bb97-ce33939adb36', 1, 'who-are-you-selling-to', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6941-71c9-b912-ec3a39b199cf', 2, 'simple-customer-profiles', '## Simple customer profiles

Write down who buys from you: age, place, what they need.

Use this profile to choose where and how you post.
');
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6942-77b8-803c-a0d71f8f6b61', 1, 'check-customers', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6953-7536-a1c3-a218c533d594', 1, 'reading-your-numbers', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6953-7536-a1c3-aa88eccc1d15', 2, 'clicks-reach-and-sales', '## Clicks, reach and sales

Reach is how many people saw a post. Clicks show interest.

Sales tell you what really worked. Compare them each week.
');
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a278d2-6955-7419-9370-9da1f7bb00fc', 1, 'check-numbers', NULL);
--> statement-breakpoint
INSERT INTO `_m15_lesson_values` (`id`, `version`, `slug`, `markdown`) VALUES ('01a27cff-059c-743a-a714-bfe541c8e8f2', 1, 'qwe', '');
--> statement-breakpoint
-- m15-values:end
INSERT INTO `batch_guard` (`name`, `expected`, `actual`)
SELECT 'm15_lesson_values',
	(SELECT count(*) FROM `lessons`),
	(SELECT count(*) FROM `lessons` AS l JOIN `_m15_lesson_values` AS v ON v.`id` = l.`id`
		WHERE l.`type` <> 'document' OR (v.`version` = l.`version` AND v.`markdown` IS NOT NULL));
--> statement-breakpoint
CREATE TABLE `__new_lessons` (
	`id` text PRIMARY KEY NOT NULL,
	`course_id` text NOT NULL,
	`section_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`duration_seconds` integer NOT NULL,
	`video_source` text,
	`video_ref` text,
	`slug` text NOT NULL,
	`slug_locked_at` integer,
	`description` text DEFAULT '' NOT NULL,
	`document_body` text,
	`pdf_key` text,
	`removed_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`course_id`,`section_id`) REFERENCES `sections`(`course_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "lessons_type" CHECK("__new_lessons"."type" in ('video', 'document', 'quiz')),
	CONSTRAINT "lessons_title_length" CHECK(length(trim("__new_lessons"."title")) between 1 and 120),
	CONSTRAINT "lessons_duration_seconds" CHECK("__new_lessons"."duration_seconds" > 0),
	CONSTRAINT "lessons_video_source" CHECK("__new_lessons"."video_source" is null or "__new_lessons"."video_source" in ('youtube', 'vimeo', 'stream')),
	CONSTRAINT "lessons_video_fields" CHECK(("__new_lessons"."type" = 'video') = ("__new_lessons"."video_source" is not null and "__new_lessons"."video_ref" is not null)),
	CONSTRAINT "lessons_document_fields" CHECK(("__new_lessons"."type" = 'document') = ("__new_lessons"."document_body" is not null)),
	CONSTRAINT "lessons_document_body_length" CHECK("__new_lessons"."document_body" is null or length("__new_lessons"."document_body") <= 100000),
	CONSTRAINT "lessons_slug_format" CHECK(length("__new_lessons"."slug") between 1 and 80 and "__new_lessons"."slug" not glob '*[^a-z0-9-]*' and "__new_lessons"."slug" not like '-%' and "__new_lessons"."slug" not like '%-' and "__new_lessons"."slug" not like '%--%'),
	CONSTRAINT "lessons_description_length" CHECK(length("__new_lessons"."description") <= 160),
	CONSTRAINT "lessons_pdf_document_only" CHECK("__new_lessons"."pdf_key" is null or "__new_lessons"."type" = 'document'),
	CONSTRAINT "lessons_version" CHECK("__new_lessons"."version" >= 1)
);
--> statement-breakpoint
-- Temporary: the children's two-column keys need a unique index on the parent while rows are copied.
CREATE UNIQUE INDEX `__new_lessons_course_id_unique` ON `__new_lessons` (`course_id`,`id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `lessons_course_slug_unique` ON `__new_lessons` (`course_id`,`slug`);
--> statement-breakpoint
CREATE TABLE `__new_questions` (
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
	FOREIGN KEY (`course_id`,`lesson_id`) REFERENCES `__new_lessons`(`course_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`course_id`,`section_id`) REFERENCES `sections`(`course_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "questions_pool" CHECK("__new_questions"."pool" in ('lesson', 'exam')),
	CONSTRAINT "questions_pool_parent" CHECK(("__new_questions"."pool" = 'lesson' and "__new_questions"."lesson_id" is not null and "__new_questions"."section_id" is null) or ("__new_questions"."pool" = 'exam' and "__new_questions"."lesson_id" is null and "__new_questions"."section_id" is not null)),
	CONSTRAINT "questions_type" CHECK("__new_questions"."type" in ('single', 'multi', 'true_false', 'fill_blank', 'matching', 'ordering')),
	CONSTRAINT "questions_prompt_length" CHECK(length(trim("__new_questions"."prompt")) between 1 and 1000),
	CONSTRAINT "questions_content_json" CHECK(json_valid("__new_questions"."content_json")),
	CONSTRAINT "questions_answer_key_json" CHECK(json_valid("__new_questions"."answer_key_json")),
	CONSTRAINT "questions_exam_no_explanation" CHECK("__new_questions"."explanation" is null or "__new_questions"."pool" = 'lesson'),
	CONSTRAINT "questions_version" CHECK("__new_questions"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE `__new_course_progress` (
	`user_id` text NOT NULL,
	`course_id` text NOT NULL,
	`started_at` integer NOT NULL,
	`last_lesson_id` text,
	`last_activity_at` integer NOT NULL,
	`completed_at` integer,
	PRIMARY KEY(`user_id`, `course_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`last_lesson_id`) REFERENCES `__new_lessons`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `__new_lesson_progress` (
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
	FOREIGN KEY (`user_id`,`course_id`) REFERENCES `__new_course_progress`(`user_id`,`course_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`course_id`,`lesson_id`) REFERENCES `__new_lessons`(`course_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "lesson_progress_position" CHECK("__new_lesson_progress"."video_position_seconds" >= 0),
	CONSTRAINT "lesson_progress_completed_via" CHECK("__new_lesson_progress"."completed_via" is null or "__new_lesson_progress"."completed_via" in ('video', 'document', 'quiz', 'carryover')),
	CONSTRAINT "lesson_progress_completed" CHECK(("__new_lesson_progress"."completed_at" is null) = ("__new_lesson_progress"."completed_via" is null))
);
--> statement-breakpoint
CREATE TABLE `__new_quiz_attempts` (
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
	FOREIGN KEY (`course_id`,`lesson_id`) REFERENCES `__new_lessons`(`course_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "quiz_attempts_answers_json" CHECK(json_valid("__new_quiz_attempts"."answers_json")),
	CONSTRAINT "quiz_attempts_counts" CHECK("__new_quiz_attempts"."question_count" > 0 and "__new_quiz_attempts"."correct_count" between 0 and "__new_quiz_attempts"."question_count"),
	CONSTRAINT "quiz_attempts_score" CHECK("__new_quiz_attempts"."score_percent" = ("__new_quiz_attempts"."correct_count" * 100) / "__new_quiz_attempts"."question_count"),
	CONSTRAINT "quiz_attempts_passed" CHECK("__new_quiz_attempts"."passed" = ("__new_quiz_attempts"."correct_count" * 100 >= "__new_quiz_attempts"."question_count" * 70))
);
--> statement-breakpoint
CREATE TABLE `__new_exam_try_questions` (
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
	FOREIGN KEY (`question_id`) REFERENCES `__new_questions`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`section_id`) REFERENCES `sections`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "exam_try_questions_position" CHECK("__new_exam_try_questions"."position" between 1 and 100),
	CONSTRAINT "exam_try_questions_content_json" CHECK(json_valid("__new_exam_try_questions"."content_json")),
	CONSTRAINT "exam_try_questions_answer_key_json" CHECK(json_valid("__new_exam_try_questions"."answer_key_json")),
	CONSTRAINT "exam_try_questions_answer_json" CHECK("__new_exam_try_questions"."answer_json" is null or json_valid("__new_exam_try_questions"."answer_json")),
	CONSTRAINT "exam_try_questions_answered" CHECK(("__new_exam_try_questions"."answer_json" is null) = ("__new_exam_try_questions"."answered_at" is null)),
	CONSTRAINT "exam_try_questions_is_correct" CHECK("__new_exam_try_questions"."is_correct" is null or "__new_exam_try_questions"."is_correct" in (0, 1))
);
--> statement-breakpoint
INSERT INTO `__new_lessons` (`id`, `course_id`, `section_id`, `type`, `title`, `sort_order`, `duration_seconds`, `video_source`, `video_ref`, `slug`, `slug_locked_at`, `description`, `document_body`, `pdf_key`, `removed_at`, `version`, `created_at`, `updated_at`)
SELECT l.`id`, l.`course_id`, l.`section_id`, l.`type`, l.`title`, l.`sort_order`, l.`duration_seconds`, l.`video_source`, l.`video_ref`, v.`slug`, NULL, '', CASE WHEN l.`type` = 'document' THEN v.`markdown` END, l.`pdf_key`, l.`removed_at`, l.`version`, l.`created_at`, l.`updated_at`
FROM `lessons` AS l JOIN `_m15_lesson_values` AS v ON v.`id` = l.`id`;
--> statement-breakpoint
INSERT INTO `__new_questions` (`id`, `course_id`, `pool`, `lesson_id`, `section_id`, `type`, `prompt`, `content_json`, `answer_key_json`, `explanation`, `sort_order`, `removed_at`, `version`, `created_at`, `updated_at`) SELECT `id`, `course_id`, `pool`, `lesson_id`, `section_id`, `type`, `prompt`, `content_json`, `answer_key_json`, `explanation`, `sort_order`, `removed_at`, `version`, `created_at`, `updated_at` FROM `questions`;
--> statement-breakpoint
INSERT INTO `__new_course_progress` (`user_id`, `course_id`, `started_at`, `last_lesson_id`, `last_activity_at`, `completed_at`) SELECT `user_id`, `course_id`, `started_at`, `last_lesson_id`, `last_activity_at`, `completed_at` FROM `course_progress`;
--> statement-breakpoint
INSERT INTO `__new_lesson_progress` (`user_id`, `course_id`, `lesson_id`, `video_position_seconds`, `last_beat_at`, `completed_at`, `completed_via`, `created_at`, `updated_at`) SELECT `user_id`, `course_id`, `lesson_id`, `video_position_seconds`, `last_beat_at`, `completed_at`, `completed_via`, `created_at`, `updated_at` FROM `lesson_progress`;
--> statement-breakpoint
INSERT INTO `__new_quiz_attempts` (`id`, `user_id`, `course_id`, `lesson_id`, `answers_json`, `correct_count`, `question_count`, `score_percent`, `passed`, `created_at`) SELECT `id`, `user_id`, `course_id`, `lesson_id`, `answers_json`, `correct_count`, `question_count`, `score_percent`, `passed`, `created_at` FROM `quiz_attempts`;
--> statement-breakpoint
INSERT INTO `__new_exam_try_questions` (`try_id`, `position`, `question_id`, `section_id`, `content_json`, `answer_key_json`, `answer_json`, `answered_at`, `is_correct`) SELECT `try_id`, `position`, `question_id`, `section_id`, `content_json`, `answer_key_json`, `answer_json`, `answered_at`, `is_correct` FROM `exam_try_questions`;
--> statement-breakpoint
DROP TABLE `exam_try_questions`;
--> statement-breakpoint
DROP TABLE `quiz_attempts`;
--> statement-breakpoint
DROP TABLE `lesson_progress`;
--> statement-breakpoint
DROP TABLE `course_progress`;
--> statement-breakpoint
DROP TABLE `questions`;
--> statement-breakpoint
DROP TABLE `lessons`;
--> statement-breakpoint
ALTER TABLE `__new_lessons` RENAME TO `lessons`;
--> statement-breakpoint
ALTER TABLE `__new_questions` RENAME TO `questions`;
--> statement-breakpoint
ALTER TABLE `__new_course_progress` RENAME TO `course_progress`;
--> statement-breakpoint
ALTER TABLE `__new_lesson_progress` RENAME TO `lesson_progress`;
--> statement-breakpoint
ALTER TABLE `__new_quiz_attempts` RENAME TO `quiz_attempts`;
--> statement-breakpoint
ALTER TABLE `__new_exam_try_questions` RENAME TO `exam_try_questions`;
--> statement-breakpoint
CREATE INDEX `course_progress_course_idx` ON `course_progress` (`course_id`);
--> statement-breakpoint
CREATE INDEX `course_progress_mine_idx` ON `course_progress` (`user_id`,"last_activity_at" desc);
--> statement-breakpoint
CREATE INDEX `exam_try_questions_question_idx` ON `exam_try_questions` (`question_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `exam_try_questions_question_unique` ON `exam_try_questions` (`try_id`,`question_id`);
--> statement-breakpoint
CREATE INDEX `exam_try_questions_section_idx` ON `exam_try_questions` (`section_id`);
--> statement-breakpoint
CREATE INDEX `lesson_progress_course_idx` ON `lesson_progress` (`user_id`,`course_id`);
--> statement-breakpoint
CREATE INDEX `lesson_progress_done_idx` ON `lesson_progress` (`lesson_id`) WHERE "lesson_progress"."completed_at" is not null;
--> statement-breakpoint
CREATE UNIQUE INDEX `lessons_course_id_unique` ON `lessons` (`course_id`,`id`);
--> statement-breakpoint
CREATE INDEX `lessons_course_live_idx` ON `lessons` (`course_id`) WHERE "lessons"."removed_at" is null;
--> statement-breakpoint
CREATE INDEX `lessons_section_sort_idx` ON `lessons` (`section_id`,`sort_order`) WHERE "lessons"."removed_at" is null;
--> statement-breakpoint
CREATE INDEX `questions_exam_pool_idx` ON `questions` (`course_id`,`section_id`) WHERE "questions"."pool" = 'exam' and "questions"."removed_at" is null;
--> statement-breakpoint
CREATE INDEX `questions_lesson_idx` ON `questions` (`lesson_id`,`sort_order`) WHERE "questions"."removed_at" is null;
--> statement-breakpoint
CREATE INDEX `quiz_attempts_mine_idx` ON `quiz_attempts` (`user_id`,`lesson_id`,`created_at`);
--> statement-breakpoint
DROP INDEX `__new_lessons_course_id_unique`;
--> statement-breakpoint
-- A lesson's slug is locked once the lesson first became public (M16 sets slug_locked_at, decision 0047): its
-- address is shared and indexed. The lock itself is one-way. The lessons service refuses first with 409 SLUG_LOCKED;
-- this trigger is the final guard. To allow changes again: a new migration with `DROP TRIGGER lessons_slug_locked;`.
CREATE TRIGGER `lessons_slug_locked` BEFORE UPDATE OF `slug`, `slug_locked_at` ON `lessons`
WHEN OLD.`slug_locked_at` IS NOT NULL AND (NEW.`slug` <> OLD.`slug` OR NEW.`slug_locked_at` IS NOT OLD.`slug_locked_at`)
BEGIN
  SELECT RAISE(ABORT, 'LESSON_SLUG_LOCKED');
END;
--> statement-breakpoint
DROP TABLE `_m15_lesson_values`;
