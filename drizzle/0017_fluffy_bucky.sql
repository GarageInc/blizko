CREATE TABLE `portfolio_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`pro_id` text NOT NULL,
	`client_id` text NOT NULL,
	`object_key` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`status` text DEFAULT 'uploading' NOT NULL,
	`consent_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`pro_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`consent_id`) REFERENCES `consent_receipts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `portfolio_retry` ON `portfolio_photos` (`pro_id`,`client_id`);--> statement-breakpoint
CREATE INDEX `portfolio_owner` ON `portfolio_photos` (`pro_id`,`status`);--> statement-breakpoint
ALTER TABLE `bids` ADD `revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `bids` ADD `withdrawn_at` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `revision` integer DEFAULT 0 NOT NULL;