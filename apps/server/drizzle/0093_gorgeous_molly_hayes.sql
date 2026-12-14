ALTER TABLE `vocab_reviews` ADD `attempt_id` varchar(64);--> statement-breakpoint
ALTER TABLE `vocab_reviews` ADD CONSTRAINT `vocab_reviews_attempt_idx` UNIQUE(`user_id`,`attempt_id`);