CREATE TABLE `presentation_access` (
	`code_hash` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`expires_at` integer NOT NULL,
	`session_hash` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `presentation_access_session_hash_unique` ON `presentation_access` (`session_hash`);--> statement-breakpoint
CREATE INDEX `presentation_owner` ON `presentation_access` (`owner`);