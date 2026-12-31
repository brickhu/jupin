CREATE TABLE `ad_error_events` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`stage` varchar(16) NOT NULL,
	`err_code` int,
	`err_msg` varchar(255),
	`category` varchar(16) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `ad_error_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `ad_reward_claims` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`request_id` varchar(64) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`granted_at` datetime(3),
	CONSTRAINT `ad_reward_claims_id` PRIMARY KEY(`id`),
	CONSTRAINT `ad_reward_claims_user_request_idx` UNIQUE(`user_id`,`request_id`)
);
--> statement-breakpoint
ALTER TABLE `ad_error_events` ADD CONSTRAINT `ad_error_events_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ad_reward_claims` ADD CONSTRAINT `ad_reward_claims_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `ad_error_events_category_time_idx` ON `ad_error_events` (`category`,`created_at`);--> statement-breakpoint
CREATE INDEX `ad_error_events_time_idx` ON `ad_error_events` (`created_at`);--> statement-breakpoint
CREATE INDEX `ad_reward_claims_pending_idx` ON `ad_reward_claims` (`granted_at`,`created_at`);