CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`pro_id` text NOT NULL,
	`uploader_id` text NOT NULL,
	`message_id` text,
	`object_key` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pro_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`uploader_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `attachment_message` ON `attachments` (`message_id`);--> statement-breakpoint
CREATE INDEX `attachment_uploads` ON `attachments` (`uploader_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `chat_quotes` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`pro_id` text NOT NULL,
	`labor` integer NOT NULL,
	`materials` integer NOT NULL,
	`travel` integer NOT NULL,
	`solo_travel_fee` real,
	`scope` text NOT NULL,
	`appointment_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pro_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `quote_thread` ON `chat_quotes` (`task_id`,`pro_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `chat_reads` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`pro_id` text NOT NULL,
	`user_id` text NOT NULL,
	`last_read_at` text NOT NULL,
	`last_read_id` text NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pro_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chat_read_owner` ON `chat_reads` (`task_id`,`pro_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `neighborhood_visits` (
	`id` text PRIMARY KEY NOT NULL,
	`pro_id` text NOT NULL,
	`category` text NOT NULL,
	`area` text NOT NULL,
	`starts_at` text NOT NULL,
	`ends_at` text NOT NULL,
	`capacity` integer NOT NULL,
	`individual_price` real NOT NULL,
	`shared_price` real NOT NULL,
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`pro_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `visits_upcoming` ON `neighborhood_visits` (`status`,`starts_at`);--> statement-breakpoint
CREATE INDEX `visits_pro` ON `neighborhood_visits` (`pro_id`,`starts_at`);--> statement-breakpoint
ALTER TABLE `messages` ADD `thread_pro_id` text REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `messages` ADD `client_id` text;--> statement-breakpoint
CREATE INDEX `message_thread` ON `messages` (`task_id`,`thread_pro_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `message_retry` ON `messages` (`sender_id`,`client_id`);--> statement-breakpoint
ALTER TABLE `tasks` ADD `visit_id` text REFERENCES neighborhood_visits(id);--> statement-breakpoint
ALTER TABLE `tasks` ADD `accepted_quote_id` text;