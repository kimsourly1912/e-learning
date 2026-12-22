-- M26: approve first, then upload (decision 0066). One row per code an AI asked for; hashes only, never a device code or
-- an upload token. A grant goes with its approver and with the course it was allowed to update.
--
-- Safe with the old code still live (server/db/AGENTS.md): a new table no old code reads.
CREATE TABLE `device_grants` (
	`id` text PRIMARY KEY NOT NULL,
	`device_code_hash` text NOT NULL,
	`user_code` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`approved_by` text,
	`target_course_id` text,
	`target_version` integer,
	`target_update_id` text,
	`upload_token_hash` text,
	`created_at` integer NOT NULL,
	`code_expires_at` integer NOT NULL,
	`token_expires_at` integer,
	`last_polled_at` integer,
	`created_ip_hash` text NOT NULL,
	FOREIGN KEY (`approved_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "device_grants_status" CHECK("device_grants"."status" in ('pending', 'approved', 'denied', 'used', 'expired')),
	CONSTRAINT "device_grants_user_code" CHECK(length("device_grants"."user_code") = 8),
	CONSTRAINT "device_grants_approved_by" CHECK("device_grants"."status" not in ('approved', 'used') or "device_grants"."approved_by" is not null),
	CONSTRAINT "device_grants_target" CHECK(("device_grants"."target_course_id" is null) = ("device_grants"."target_version" is null) and ("device_grants"."target_update_id" is null or "device_grants"."target_course_id" is not null)),
	CONSTRAINT "device_grants_token" CHECK(("device_grants"."upload_token_hash" is null) = ("device_grants"."token_expires_at" is null) and ("device_grants"."upload_token_hash" is null or "device_grants"."status" in ('approved', 'used')) and ("device_grants"."status" <> 'used' or "device_grants"."upload_token_hash" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `device_grants_device_code_unique` ON `device_grants` (`device_code_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `device_grants_upload_token_unique` ON `device_grants` (`upload_token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `device_grants_open_user_code_unique` ON `device_grants` (`user_code`) WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX `device_grants_open_ip_idx` ON `device_grants` (`created_ip_hash`,`code_expires_at`) WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX `device_grants_approved_by_idx` ON `device_grants` (`approved_by`);--> statement-breakpoint
CREATE INDEX `device_grants_target_course_idx` ON `device_grants` (`target_course_id`);