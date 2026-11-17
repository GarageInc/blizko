CREATE INDEX `deletion_object_pending` ON `account_deletion_objects` (`request_id`,`status`,`lease_until`);--> statement-breakpoint
CREATE INDEX `deletion_pending` ON `account_deletions` (`status`,`updated_at`);
--> statement-breakpoint
CREATE TRIGGER account_active_reviews BEFORE INSERT ON reviews
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.author_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_reports BEFORE INSERT ON reports
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.reporter_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;

--> statement-breakpoint
CREATE TRIGGER account_active_privacy_requests BEFORE INSERT ON privacy_requests
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND account_state='active')
BEGIN SELECT RAISE(ABORT,'ACCOUNT_NOT_ACTIVE'); END;
