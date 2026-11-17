CREATE TABLE `mobile_auth_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`code_challenge` text NOT NULL,
	`redirect_uri` text NOT NULL,
	`state` text NOT NULL,
	`user_id` text,
	`code_hash` text,
	`code_expires_at` text,
	`consumed_at` text,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mobile_auth_requests_code_hash_unique` ON `mobile_auth_requests` (`code_hash`);--> statement-breakpoint
CREATE INDEX `mobile_request_expiry` ON `mobile_auth_requests` (`expires_at`);--> statement-breakpoint
CREATE TABLE `mobile_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`family_id` text NOT NULL,
	`access_hash` text NOT NULL,
	`refresh_hash` text NOT NULL,
	`expires_at` text NOT NULL,
	`refresh_expires_at` text NOT NULL,
	`revoked_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mobile_sessions_access_hash_unique` ON `mobile_sessions` (`access_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `mobile_sessions_refresh_hash_unique` ON `mobile_sessions` (`refresh_hash`);--> statement-breakpoint
CREATE INDEX `mobile_session_user` ON `mobile_sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `mobile_session_family` ON `mobile_sessions` (`family_id`);--> statement-breakpoint
CREATE INDEX `mobile_session_expiry` ON `mobile_sessions` (`refresh_expires_at`);