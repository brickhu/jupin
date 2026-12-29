CREATE TABLE `user_word_stats` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`word` varchar(64) NOT NULL,
	`read_count` int NOT NULL DEFAULT 0,
	`score_sum` double NOT NULL DEFAULT 0,
	CONSTRAINT `user_word_stats_id` PRIMARY KEY(`id`),
	CONSTRAINT `user_word_stats_user_word_idx` UNIQUE(`user_id`,`word`)
);
--> statement-breakpoint
ALTER TABLE `user_word_stats` ADD CONSTRAINT `user_word_stats_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;