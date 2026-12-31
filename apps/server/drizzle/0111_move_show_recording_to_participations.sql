ALTER TABLE `participations` ADD `show_recording` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `show_recording`;