CREATE TABLE `article_views` (
	`user_id` int NOT NULL,
	`article_id` varchar(16) NOT NULL,
	`first_seen_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`last_seen_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`impressions` int NOT NULL DEFAULT 0,
	`read_count` int NOT NULL DEFAULT 0,
	`last_score` int NOT NULL DEFAULT -1,
	`best_score` int NOT NULL DEFAULT -1,
	`interval_days` int NOT NULL DEFAULT 1,
	`due_at` datetime(3),
	CONSTRAINT `article_views_user_id_article_id_pk` PRIMARY KEY(`user_id`,`article_id`)
);
--> statement-breakpoint
ALTER TABLE `users` ADD `level` int DEFAULT 2 NOT NULL;--> statement-breakpoint
CREATE INDEX `article_views_due_idx` ON `article_views` (`user_id`,`due_at`);--> statement-breakpoint
CREATE INDEX `article_views_seen_idx` ON `article_views` (`user_id`,`last_seen_at`);