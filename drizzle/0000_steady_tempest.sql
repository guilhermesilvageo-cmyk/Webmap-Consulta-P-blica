CREATE TABLE `layers` (
	`id` text PRIMARY KEY NOT NULL,
	`map_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text DEFAULT '#247d94' NOT NULL,
	`opacity` real DEFAULT 0.65 NOT NULL,
	`weight` real DEFAULT 2 NOT NULL,
	`visible` integer DEFAULT 1 NOT NULL,
	`kind` text DEFAULT 'vector' NOT NULL,
	`url` text DEFAULT '' NOT NULL,
	`service_layer` text DEFAULT '' NOT NULL,
	`feature_count` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `layers_map` ON `layers` (`map_id`);--> statement-breakpoint
CREATE TABLE `maps` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`lat` real DEFAULT -15.8 NOT NULL,
	`lng` real DEFAULT -47.9 NOT NULL,
	`zoom` integer DEFAULT 5 NOT NULL,
	`basemap` text DEFAULT 'street' NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `maps_owner` ON `maps` (`owner`);--> statement-breakpoint
CREATE TABLE `points` (
	`id` text PRIMARY KEY NOT NULL,
	`map_id` text NOT NULL,
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`category` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `points_map` ON `points` (`map_id`);