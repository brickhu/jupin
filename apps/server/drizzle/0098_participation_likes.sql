CREATE TABLE `participation_likes` (
	`participation_id` varchar(24) NOT NULL,
	`user_id` int NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `participation_likes_participation_id_user_id_pk` PRIMARY KEY(`participation_id`,`user_id`)
);
--> statement-breakpoint
ALTER TABLE `participation_likes` ADD CONSTRAINT `participation_likes_participation_id_participations_id_fk` FOREIGN KEY (`participation_id`) REFERENCES `participations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `participation_likes` ADD CONSTRAINT `participation_likes_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `participation_likes_user_time_idx` ON `participation_likes` (`user_id`,`created_at`);