ALTER TABLE `profiles` ADD `availability_updated_at` text;--> statement-breakpoint
ALTER TABLE `profiles` ADD `service_radius_km` integer DEFAULT 30 NOT NULL;