CREATE TABLE `point_ledger` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`delta` int NOT NULL,
	`reason` varchar(64) NOT NULL,
	`ref_type` varchar(16) NOT NULL,
	`ref_id` varchar(64) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `point_ledger_id` PRIMARY KEY(`id`),
	CONSTRAINT `point_ledger_idem_idx` UNIQUE(`reason`,`ref_type`,`ref_id`,`user_id`)
);
--> statement-breakpoint
ALTER TABLE `submissions` ADD `points_earned` int;--> statement-breakpoint
ALTER TABLE `submissions` ADD `points_meta` text;--> statement-breakpoint
ALTER TABLE `point_ledger` ADD CONSTRAINT `point_ledger_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `point_ledger_user_idx` ON `point_ledger` (`user_id`,`created_at`);