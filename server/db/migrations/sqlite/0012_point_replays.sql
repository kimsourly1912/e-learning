CREATE TABLE `point_replays` (
	`user_id` text PRIMARY KEY NOT NULL,
	`replayed_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
