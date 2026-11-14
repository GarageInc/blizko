ALTER TABLE `tasks` ADD `completed_at` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `share_location` integer DEFAULT 0 NOT NULL;