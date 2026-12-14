CREATE TABLE `vocab_exams` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`session_id` varchar(64) NOT NULL,
	`word_count` int NOT NULL,
	`completed_at` datetime(3) NOT NULL,
	`next_exam_at` datetime(3) NOT NULL,
	CONSTRAINT `vocab_exams_id` PRIMARY KEY(`id`),
	CONSTRAINT `vocab_exams_session_idx` UNIQUE(`user_id`,`session_id`)
);
--> statement-breakpoint
ALTER TABLE `vocab_exams` ADD CONSTRAINT `vocab_exams_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `vocab_exams_user_time_idx` ON `vocab_exams` (`user_id`,`completed_at`);