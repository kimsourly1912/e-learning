-- M22: API keys for course import (decision 0058). The @better-auth/api-key plugin's table, in snake_case, with two
-- checks of ours: every key expires, and permissions is valid JSON. The plugin stores only the SHA-256 hash of a key.
--
-- drizzle-kit also emitted a rebuild of `courses` though the courses table is the same in the 0017 and 0018 snapshots
-- (the CHECK that 0017 added by hand). A rebuild of `courses` on D1 acts on every table that points at it, and nothing
-- about courses changes, so it was removed by hand.
--
-- Safe with the old code still live (server/AGENTS.md): a new table no old code reads.
CREATE TABLE `apikey` (
	`id` text PRIMARY KEY NOT NULL,
	`config_id` text DEFAULT 'default' NOT NULL,
	`name` text,
	`start` text,
	`reference_id` text NOT NULL,
	`prefix` text,
	`key` text NOT NULL,
	`refill_interval` integer,
	`refill_amount` integer,
	`last_refill_at` integer,
	`enabled` integer DEFAULT true,
	`rate_limit_enabled` integer DEFAULT true,
	`rate_limit_time_window` integer,
	`rate_limit_max` integer,
	`request_count` integer DEFAULT 0,
	`remaining` integer,
	`last_request` integer,
	`expires_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`permissions` text,
	`metadata` text,
	FOREIGN KEY (`reference_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "apikey_expires_at_required" CHECK("apikey"."expires_at" is not null),
	CONSTRAINT "apikey_permissions_json" CHECK("apikey"."permissions" is null or json_valid("apikey"."permissions"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `apikey_key_unique` ON `apikey` (`key`);--> statement-breakpoint
CREATE INDEX `apikey_reference_id_idx` ON `apikey` (`reference_id`);
