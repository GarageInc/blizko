CREATE TABLE `notification_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`task_id` text,
	`kind` text NOT NULL,
	`created_at` text NOT NULL,
	`delivered_at` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` text,
	`read_at` text,
	`lease_until` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `notification_pending` ON `notification_outbox` (`delivered_at`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `notification_user` ON `notification_outbox` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`lang` text DEFAULT 'en' NOT NULL,
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`created_at` text NOT NULL,
	`last_used_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint_unique` ON `push_subscriptions` (`endpoint`);--> statement-breakpoint
CREATE INDEX `push_user` ON `push_subscriptions` (`user_id`);--> statement-breakpoint
CREATE TABLE `quote_acceptances` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text NOT NULL,
	`client_id` text NOT NULL,
	`task_id` text NOT NULL,
	`quote_id` text NOT NULL,
	`expected_quote_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`quote_id`) REFERENCES `chat_quotes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `acceptance_retry` ON `quote_acceptances` (`customer_id`,`client_id`);--> statement-breakpoint
CREATE INDEX `acceptance_task` ON `quote_acceptances` (`task_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `task_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`uploader_id` text NOT NULL,
	`object_key` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`created_at` text NOT NULL,
	`client_id` text,
	`request_hash` text,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`uploader_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `task_photo_retry` ON `task_photos` (`uploader_id`,`client_id`);--> statement-breakpoint
CREATE INDEX `task_photo_task` ON `task_photos` (`task_id`);--> statement-breakpoint
ALTER TABLE `attachments` ADD `client_id` text;--> statement-breakpoint
ALTER TABLE `attachments` ADD `request_hash` text;--> statement-breakpoint
CREATE UNIQUE INDEX `attachment_retry` ON `attachments` (`uploader_id`,`client_id`);--> statement-breakpoint
ALTER TABLE `chat_quotes` ADD `client_id` text;--> statement-breakpoint
ALTER TABLE `chat_quotes` ADD `request_hash` text;--> statement-breakpoint
CREATE UNIQUE INDEX `quote_retry` ON `chat_quotes` (`pro_id`,`client_id`);--> statement-breakpoint
ALTER TABLE `messages` ADD `kind` text DEFAULT 'text' NOT NULL;--> statement-breakpoint
ALTER TABLE `messages` ADD `quote_id` text;--> statement-breakpoint
ALTER TABLE `neighborhood_visits` ADD `client_id` text;--> statement-breakpoint
ALTER TABLE `neighborhood_visits` ADD `request_hash` text;--> statement-breakpoint
CREATE UNIQUE INDEX `visit_retry` ON `neighborhood_visits` (`pro_id`,`client_id`);--> statement-breakpoint
ALTER TABLE `tasks` ADD `client_id` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `request_hash` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `reservation_expires_at` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `replacement_task_id` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `replaces_task_id` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `replacement_reason` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `preferred_time` text;--> statement-breakpoint
CREATE UNIQUE INDEX `task_retry` ON `tasks` (`customer_id`,`client_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `task_replacement` ON `tasks` (`replaces_task_id`);