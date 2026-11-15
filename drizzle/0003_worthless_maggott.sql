ALTER TABLE `oauth_accounts` ADD `email` text;--> statement-breakpoint
ALTER TABLE `oauth_accounts` ADD `email_verified` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `oauth_states` ADD `return_to` text DEFAULT '/' NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `auth_provider` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `verified_email` text;