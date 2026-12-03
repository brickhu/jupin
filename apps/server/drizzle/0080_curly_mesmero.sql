ALTER TABLE `participations` MODIFY COLUMN `best_submission_id` varchar(16);--> statement-breakpoint
ALTER TABLE `participations` MODIFY COLUMN `reached_at` datetime(3);--> statement-breakpoint
ALTER TABLE `participations` ADD `status` varchar(16) DEFAULT 'confirmed' NOT NULL;--> statement-breakpoint
ALTER TABLE `participations` ADD `pending_submission_id` varchar(16);