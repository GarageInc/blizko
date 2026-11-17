CREATE TABLE `account_deletion_objects` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`request_id` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`lease_until` text,
	`last_error` text,
	FOREIGN KEY (`request_id`) REFERENCES `account_deletions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `account_deletion_objects_key_unique` ON `account_deletion_objects` (`key`);--> statement-breakpoint
CREATE TABLE `account_deletions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`reason` text,
	`requested_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`completed_at` text,
	`retention_note` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `account_deletions_user_id_unique` ON `account_deletions` (`user_id`);--> statement-breakpoint
CREATE TABLE `deleted_identities` (
	`provider` text NOT NULL,
	`subject_hash` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deleted_provider_subject` ON `deleted_identities` (`provider`,`subject_hash`);--> statement-breakpoint
CREATE TABLE `favorites` (
	`user_id` text NOT NULL,
	`pro_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pro_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `favorite_owner_pro` ON `favorites` (`user_id`,`pro_id`);--> statement-breakpoint
CREATE INDEX `favorite_page` ON `favorites` (`user_id`,`created_at`,`pro_id`);--> statement-breakpoint
ALTER TABLE `users` ADD `account_state` text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `deleted_at` text;--> statement-breakpoint
CREATE INDEX `profile_map` ON `profiles` (`hidden`,`lat`,`lng`);--> statement-breakpoint
CREATE INDEX `review_page` ON `reviews` (`pro_id`,`hidden`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `task_feed_page` ON `tasks` (`hidden`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `task_customer_page` ON `tasks` (`customer_id`,`created_at`,`id`);
--> statement-breakpoint
CREATE TRIGGER account_active_tasks BEFORE INSERT ON tasks
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.customer_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_bids BEFORE INSERT ON bids
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.pro_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_messages BEFORE INSERT ON messages
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.sender_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_profiles BEFORE INSERT ON profiles
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_attachments BEFORE INSERT ON attachments
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.uploader_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_task_photos BEFORE INSERT ON task_photos
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.uploader_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_chat_quotes BEFORE INSERT ON chat_quotes
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.pro_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_quote_acceptances BEFORE INSERT ON quote_acceptances
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.customer_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_neighborhood_visits BEFORE INSERT ON neighborhood_visits
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.pro_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_profile_imports BEFORE INSERT ON profile_imports
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_public_profiles BEFORE INSERT ON public_profiles
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.pro_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_user_drafts BEFORE INSERT ON user_drafts
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_consent_receipts BEFORE INSERT ON consent_receipts
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_favorites BEFORE INSERT ON favorites
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_push_subscriptions BEFORE INSERT ON push_subscriptions
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_oauth_accounts BEFORE INSERT ON oauth_accounts
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_sessions BEFORE INSERT ON sessions
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_assignment BEFORE UPDATE OF status,pro_id ON tasks
WHEN NEW.status='assigned' AND (NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.customer_id AND account_state='active') OR NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.pro_id AND account_state='active'))
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;
--> statement-breakpoint
CREATE TRIGGER account_active_invitation BEFORE INSERT ON tasks
WHEN NEW.invited_pro_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.invited_pro_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;
--> statement-breakpoint
CREATE TRIGGER account_inactive_notifications BEFORE INSERT ON notification_outbox
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND account_state='active')
BEGIN SELECT RAISE(IGNORE); END;
