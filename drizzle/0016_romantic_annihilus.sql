CREATE TABLE `account_uploads` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`object_key` text NOT NULL,
	`status` text DEFAULT 'writing' NOT NULL,
	`started_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `account_upload_owner` ON `account_uploads` (`user_id`,`status`);
--> statement-breakpoint
CREATE TRIGGER account_active_upload_reservation BEFORE INSERT ON account_uploads
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;
