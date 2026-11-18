CREATE TABLE `analytics_events` (
	`event_id` text PRIMARY KEY NOT NULL,
	`journey_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`schema_version` integer DEFAULT 1 NOT NULL,
	`event` text NOT NULL,
	`outcome` text NOT NULL,
	`reason` text,
	`duration_ms` integer,
	`action_id` text,
	`category` text,
	`result_bucket` text,
	`source` text NOT NULL,
	`occurred_at` text NOT NULL,
	`received_at` text NOT NULL,
	`payload_hash` text NOT NULL,
	`request_id` text,
	FOREIGN KEY (`journey_id`) REFERENCES `analytics_journeys`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "analytics_sequence_positive" CHECK("analytics_events"."sequence">0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `analytics_sequence` ON `analytics_events` (`journey_id`,`sequence`);--> statement-breakpoint
CREATE UNIQUE INDEX `analytics_conversion` ON `analytics_events` (`journey_id`,`action_id`,`event`) WHERE "analytics_events"."source"='server' AND "analytics_events"."outcome"='succeeded' AND "analytics_events"."action_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `analytics_event_received` ON `analytics_events` (`received_at`,`event_id`);--> statement-breakpoint
CREATE INDEX `analytics_journey_received` ON `analytics_events` (`journey_id`,`received_at`);--> statement-breakpoint
CREATE TABLE `analytics_journeys` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`policy_version` text NOT NULL,
	`consent_text` text NOT NULL,
	`language` text NOT NULL,
	`device_class` text NOT NULL,
	`release` text NOT NULL,
	`created_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`closed_at` text,
	`delete_after` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `analytics_journey_created` ON `analytics_journeys` (`created_at`);--> statement-breakpoint
CREATE INDEX `analytics_journey_retention` ON `analytics_journeys` (`delete_after`);