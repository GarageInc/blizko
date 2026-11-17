CREATE TABLE `consent_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`purpose` text NOT NULL,
	`version` text NOT NULL,
	`consent_text` text NOT NULL,
	`scope` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`revoked_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `consent_owner` ON `consent_receipts` (`user_id`,`purpose`);--> statement-breakpoint
CREATE TABLE `email_campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`subject` text NOT NULL,
	`body` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `email_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`subscription_id` text NOT NULL,
	`kind` text NOT NULL,
	`campaign_id` text,
	`subject` text NOT NULL,
	`body` text NOT NULL,
	`created_at` text NOT NULL,
	`sent_at` text,
	`status` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`lease_until` text,
	FOREIGN KEY (`subscription_id`) REFERENCES `email_subscriptions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`campaign_id`) REFERENCES `email_campaigns`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `email_queue` ON `email_outbox` (`status`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `email_campaign_recipient` ON `email_outbox` (`subscription_id`,`campaign_id`);--> statement-breakpoint
CREATE TABLE `email_subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`status` text NOT NULL,
	`confirmation_hash` text,
	`confirmation_expires_at` text,
	`unsubscribe_hash` text NOT NULL,
	`unsubscribe_ciphertext` text,
	`requested_at` text NOT NULL,
	`confirmed_at` text,
	`unsubscribed_at` text,
	`policy_version` text NOT NULL,
	`consent_text` text NOT NULL,
	`advertising_consent` integer NOT NULL,
	`processing_consent` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `email_subscriptions_email_unique` ON `email_subscriptions` (`email`);--> statement-breakpoint
CREATE TABLE `privacy_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`resolved_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `privacy_request_owner` ON `privacy_requests` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `profile_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source_url` text,
	`source_kind` text NOT NULL,
	`permission_ref` text NOT NULL,
	`payload` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`consent_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`consent_id`) REFERENCES `consent_receipts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `import_owner` ON `profile_imports` (`user_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `public_profiles` ADD `publication_consent_id` text;