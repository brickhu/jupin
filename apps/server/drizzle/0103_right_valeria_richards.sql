CREATE TABLE `streak_filled_days` (
	`user_id` int NOT NULL,
	`date` varchar(10) NOT NULL,
	`kind` varchar(16) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `streak_filled_days_user_id_date_pk` PRIMARY KEY(`user_id`,`date`)
);
--> statement-breakpoint
ALTER TABLE `streak_filled_days` ADD CONSTRAINT `streak_filled_days_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;