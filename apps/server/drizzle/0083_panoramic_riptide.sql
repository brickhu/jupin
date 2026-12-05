CREATE TABLE `article_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`article_id` varchar(16) NOT NULL,
	`kind` varchar(16) NOT NULL,
	`at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`meta_ms` int NOT NULL DEFAULT 0,
	CONSTRAINT `article_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `article_views` ADD `play_count` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `article_views` ADD `play_ms` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `article_views` ADD `dwell_ms` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `article_views` ADD `last_play_at` datetime(3);--> statement-breakpoint
ALTER TABLE `users` ADD `play_count` int DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `article_events_article_idx` ON `article_events` (`article_id`,`at`);--> statement-breakpoint
CREATE INDEX `article_events_user_idx` ON `article_events` (`user_id`,`at`);--> statement-breakpoint
CREATE INDEX `article_events_kind_idx` ON `article_events` (`article_id`,`kind`);