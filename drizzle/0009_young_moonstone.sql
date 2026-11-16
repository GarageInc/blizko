CREATE TABLE `user_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`device_hash` text NOT NULL,
	`context` text NOT NULL,
	`payload` text NOT NULL,
	`revision` integer NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `draft_owner_device` ON `user_drafts` (`user_id`,`device_hash`);--> statement-breakpoint
CREATE INDEX `draft_expiry` ON `user_drafts` (`updated_at`);--> statement-breakpoint
ALTER TABLE `push_subscriptions` ADD `device_hash` text;