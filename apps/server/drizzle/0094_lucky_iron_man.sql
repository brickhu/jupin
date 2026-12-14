ALTER TABLE `vocab_reviews` ADD `session_id` varchar(64);--> statement-breakpoint
ALTER TABLE `vocab_reviews` ADD `was_due` boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `vocab_reviews_session_idx` ON `vocab_reviews` (`user_id`,`session_id`);