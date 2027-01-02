CREATE TABLE `playlist_sessions` (
	`seed` varchar(128) NOT NULL,
	`tag` varchar(64) NOT NULL DEFAULT '',
	`article_ids` json NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `playlist_sessions_seed` PRIMARY KEY(`seed`)
);
--> statement-breakpoint
CREATE INDEX `playlist_sessions_created_idx` ON `playlist_sessions` (`created_at`);