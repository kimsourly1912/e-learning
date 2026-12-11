CREATE TABLE `audit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text,
	`action` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`metadata_json` text DEFAULT '{}' NOT NULL,
	`request_id` text,
	`created_at` integer NOT NULL,
	CONSTRAINT "audit_events_metadata_json" CHECK(json_valid("audit_events"."metadata_json"))
);
--> statement-breakpoint
CREATE INDEX `audit_events_target_idx` ON `audit_events` (`target_type`,`target_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_events_created_at_idx` ON `audit_events` (`created_at`);--> statement-breakpoint
CREATE TABLE `job_runs` (
	`name` text PRIMARY KEY NOT NULL,
	`lock_until` integer,
	`last_started_at` integer,
	`last_success_at` integer,
	`last_success_key` text,
	`last_failure_at` integer,
	`last_error` text,
	CONSTRAINT "job_runs_last_error_length" CHECK(length("job_runs"."last_error") <= 500)
);
--> statement-breakpoint
CREATE TABLE `outbox_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`payload_json` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`lock_until` integer,
	`last_error` text,
	`created_at` integer NOT NULL,
	`sent_at` integer,
	CONSTRAINT "outbox_messages_kind" CHECK("outbox_messages"."kind" in ('email', 'r2_delete')),
	CONSTRAINT "outbox_messages_status" CHECK("outbox_messages"."status" in ('pending', 'sent', 'dead')),
	CONSTRAINT "outbox_messages_payload_json" CHECK(json_valid("outbox_messages"."payload_json")),
	CONSTRAINT "outbox_messages_attempts" CHECK("outbox_messages"."attempts" >= 0),
	CONSTRAINT "outbox_messages_sent_at" CHECK(("outbox_messages"."status" = 'sent') = ("outbox_messages"."sent_at" is not null)),
	CONSTRAINT "outbox_messages_last_error_length" CHECK(length("outbox_messages"."last_error") <= 500)
);
--> statement-breakpoint
CREATE INDEX `outbox_messages_due_idx` ON `outbox_messages` (`status`,`next_attempt_at`);