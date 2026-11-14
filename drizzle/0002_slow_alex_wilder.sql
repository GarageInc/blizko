ALTER TABLE `tasks` ADD `invited_pro_id` text REFERENCES users(id);--> statement-breakpoint
CREATE INDEX `task_invited_pro` ON `tasks` (`invited_pro_id`,`status`);