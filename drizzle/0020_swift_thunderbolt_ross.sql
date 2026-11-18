CREATE INDEX `task_pro_completed` ON `tasks` (`pro_id`,`status`,`hidden`);
--> statement-breakpoint
-- Repair tasks hidden by earlier moderation: their inaccessible active states
-- must not permanently block participant account deletion after this upgrade.
UPDATE tasks SET status='cancelled' WHERE hidden=1 AND status IN ('open','assigned','completion_requested','disputed');
