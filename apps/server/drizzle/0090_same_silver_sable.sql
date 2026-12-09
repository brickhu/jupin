ALTER TABLE `participations` MODIFY COLUMN `best_score` decimal(8,5) NOT NULL;--> statement-breakpoint
ALTER TABLE `participations` MODIFY COLUMN `worst_score` decimal(8,5) NOT NULL;--> statement-breakpoint
ALTER TABLE `submissions` MODIFY COLUMN `score` decimal(8,5);