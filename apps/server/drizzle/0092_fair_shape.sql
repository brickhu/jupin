CREATE TABLE `dict_entries` (
	`word` varchar(64) NOT NULL,
	`headword` varchar(64) NOT NULL,
	`phonetic_us` varchar(64) NOT NULL DEFAULT '',
	`phonetic_uk` varchar(64) NOT NULL DEFAULT '',
	`senses` json NOT NULL,
	`variants` json NOT NULL,
	`examples` json NOT NULL,
	`mnemonics` json NOT NULL,
	`ai_definition` text NOT NULL,
	`source` varchar(16) NOT NULL DEFAULT 'youdao',
	`fetched_at` datetime(3) NOT NULL,
	CONSTRAINT `dict_entries_word` PRIMARY KEY(`word`)
);
--> statement-breakpoint
CREATE TABLE `vocab_reviews` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`vocab_id` int NOT NULL,
	`word` varchar(64) NOT NULL,
	`correct` boolean NOT NULL,
	`quality` int NOT NULL,
	`elapsed_ms` int,
	`interval_before` int NOT NULL,
	`interval_after` int NOT NULL,
	`ease_after` int NOT NULL,
	`reward` int NOT NULL DEFAULT 0,
	`reviewed_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `vocab_reviews_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `vocab_words` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`word` varchar(64) NOT NULL,
	`headword` varchar(64) NOT NULL DEFAULT '',
	`ease` int NOT NULL DEFAULT 250,
	`interval_days` int NOT NULL DEFAULT 0,
	`repetitions` int NOT NULL DEFAULT 0,
	`lapses` int NOT NULL DEFAULT 0,
	`due_at` datetime(3) NOT NULL,
	`last_reviewed_at` datetime(3),
	`mastered` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `vocab_words_id` PRIMARY KEY(`id`),
	CONSTRAINT `vocab_words_user_word_idx` UNIQUE(`user_id`,`word`)
);
--> statement-breakpoint
ALTER TABLE `vocab_reviews` ADD CONSTRAINT `vocab_reviews_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `vocab_reviews` ADD CONSTRAINT `vocab_reviews_vocab_id_vocab_words_id_fk` FOREIGN KEY (`vocab_id`) REFERENCES `vocab_words`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `vocab_words` ADD CONSTRAINT `vocab_words_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `dict_entries_headword_idx` ON `dict_entries` (`headword`);--> statement-breakpoint
CREATE INDEX `vocab_reviews_user_time_idx` ON `vocab_reviews` (`user_id`,`reviewed_at`);--> statement-breakpoint
CREATE INDEX `vocab_reviews_vocab_idx` ON `vocab_reviews` (`vocab_id`);--> statement-breakpoint
CREATE INDEX `vocab_words_user_due_idx` ON `vocab_words` (`user_id`,`mastered`,`due_at`);