CREATE TABLE `checkin_reminders` (
	`user_id` int NOT NULL,
	`day` varchar(10) NOT NULL,
	`status` varchar(16) NOT NULL DEFAULT 'sending',
	`error` varchar(255),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`sent_at` datetime(3),
	CONSTRAINT `checkin_reminders_user_id_day_pk` PRIMARY KEY(`user_id`,`day`)
);
--> statement-breakpoint
ALTER TABLE `checkin_reminders` ADD CONSTRAINT `checkin_reminders_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;