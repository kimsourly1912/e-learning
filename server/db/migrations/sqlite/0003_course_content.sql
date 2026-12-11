CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "categories_name_length" CHECK(length(trim("categories"."name")) between 1 and 60),
	CONSTRAINT "categories_slug_format" CHECK(length("categories"."slug") between 1 and 80 and "categories"."slug" not glob '*[^a-z0-9-]*' and "categories"."slug" not like '-%' and "categories"."slug" not like '%-' and "categories"."slug" not like '%--%'),
	CONSTRAINT "categories_version" CHECK("categories"."version" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_name_unique` ON `categories` (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX `categories_slug_unique` ON `categories` (`slug`);--> statement-breakpoint
CREATE TABLE `courses` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`cover_key` text,
	`category_id` text,
	`access_type` text DEFAULT 'free' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`exam_questions_per_try` integer DEFAULT 20 NOT NULL,
	`published_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "courses_title_length" CHECK(length(trim("courses"."title")) between 1 and 120),
	CONSTRAINT "courses_slug_format" CHECK(length("courses"."slug") between 1 and 80 and "courses"."slug" not glob '*[^a-z0-9-]*' and "courses"."slug" not like '-%' and "courses"."slug" not like '%-' and "courses"."slug" not like '%--%'),
	CONSTRAINT "courses_access_type" CHECK("courses"."access_type" in ('free', 'paid')),
	CONSTRAINT "courses_status" CHECK("courses"."status" in ('draft', 'published', 'unpublished')),
	CONSTRAINT "courses_exam_questions_per_try" CHECK("courses"."exam_questions_per_try" >= 10),
	CONSTRAINT "courses_published_has_category" CHECK("courses"."status" = 'draft' or ("courses"."category_id" is not null and "courses"."published_at" is not null)),
	CONSTRAINT "courses_version" CHECK("courses"."version" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `courses_slug_unique` ON `courses` (`slug`);--> statement-breakpoint
CREATE INDEX `courses_catalog_idx` ON `courses` (`status`,`category_id`);--> statement-breakpoint
CREATE TABLE `lessons` (
	`id` text PRIMARY KEY NOT NULL,
	`course_id` text NOT NULL,
	`section_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`duration_seconds` integer NOT NULL,
	`video_source` text,
	`video_ref` text,
	`document_body` text,
	`pdf_key` text,
	`removed_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`course_id`,`section_id`) REFERENCES `sections`(`course_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "lessons_type" CHECK("lessons"."type" in ('video', 'document', 'quiz')),
	CONSTRAINT "lessons_title_length" CHECK(length(trim("lessons"."title")) between 1 and 120),
	CONSTRAINT "lessons_duration_seconds" CHECK("lessons"."duration_seconds" > 0),
	CONSTRAINT "lessons_video_source" CHECK("lessons"."video_source" is null or "lessons"."video_source" in ('youtube', 'vimeo', 'stream')),
	CONSTRAINT "lessons_video_fields" CHECK(("lessons"."type" = 'video') = ("lessons"."video_source" is not null and "lessons"."video_ref" is not null)),
	CONSTRAINT "lessons_document_fields" CHECK(("lessons"."type" = 'document') = ("lessons"."document_body" is not null)),
	CONSTRAINT "lessons_document_body_json" CHECK("lessons"."document_body" is null or json_valid("lessons"."document_body")),
	CONSTRAINT "lessons_pdf_document_only" CHECK("lessons"."pdf_key" is null or "lessons"."type" = 'document'),
	CONSTRAINT "lessons_version" CHECK("lessons"."version" >= 1)
);
--> statement-breakpoint
CREATE INDEX `lessons_section_sort_idx` ON `lessons` (`section_id`,`sort_order`) WHERE "lessons"."removed_at" is null;--> statement-breakpoint
CREATE INDEX `lessons_course_live_idx` ON `lessons` (`course_id`) WHERE "lessons"."removed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `lessons_course_id_unique` ON `lessons` (`course_id`,`id`);--> statement-breakpoint
CREATE TABLE `sections` (
	`id` text PRIMARY KEY NOT NULL,
	`course_id` text NOT NULL,
	`title` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`removed_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "sections_title_length" CHECK(length(trim("sections"."title")) between 1 and 120),
	CONSTRAINT "sections_version" CHECK("sections"."version" >= 1)
);
--> statement-breakpoint
CREATE INDEX `sections_course_sort_idx` ON `sections` (`course_id`,`sort_order`) WHERE "sections"."removed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `sections_course_id_unique` ON `sections` (`course_id`,`id`);