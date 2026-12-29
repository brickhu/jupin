CREATE TABLE `vocab_session_cards` (
	`session_id` varchar(64) NOT NULL,
	`vocab_id` int NOT NULL,
	`word` varchar(64) NOT NULL,
	`position` int NOT NULL,
	`answered_at` datetime(3),
	`correct` boolean,
	CONSTRAINT `vocab_session_cards_session_id_vocab_id_pk` PRIMARY KEY(`session_id`,`vocab_id`),
	CONSTRAINT `vocab_review_session_cards_pos_idx` UNIQUE(`session_id`,`position`)
);
--> statement-breakpoint
CREATE TABLE `vocab_review_sessions` (
	`id` varchar(64) NOT NULL,
	`user_id` int NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`settled_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `vocab_review_sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `vocab_session_cards` ADD CONSTRAINT `vocab_session_cards_session_id_vocab_review_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `vocab_review_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `vocab_session_cards` ADD CONSTRAINT `vocab_session_cards_vocab_id_vocab_words_id_fk` FOREIGN KEY (`vocab_id`) REFERENCES `vocab_words`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `vocab_review_sessions` ADD CONSTRAINT `vocab_review_sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `vocab_review_session_cards_vocab_idx` ON `vocab_session_cards` (`vocab_id`);--> statement-breakpoint
CREATE INDEX `vocab_review_sessions_user_idx` ON `vocab_review_sessions` (`user_id`,`created_at`);