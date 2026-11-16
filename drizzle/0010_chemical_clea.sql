CREATE TABLE `public_profiles` (
	`photo_key` text,
	`photo_uploaded_at` text,
	`pro_id` text PRIMARY KEY NOT NULL,
	`published` integer DEFAULT 0 NOT NULL,
	`name` text NOT NULL,
	`bio` text NOT NULL,
	`city` text NOT NULL,
	`city_key` text NOT NULL,
	`years_experience` integer,
	`photo_url` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`pro_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `public_profile_city` ON `public_profiles` (`published`,`city_key`);