ALTER TABLE `articles` ADD `play_count` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `play_count`;