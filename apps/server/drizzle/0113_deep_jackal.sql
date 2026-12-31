CREATE TABLE `playlist_weight_boosts` (
	`scope` enum('global','daily') NOT NULL,
	`day` varchar(10) NOT NULL DEFAULT '',
	`article_id` varchar(16) NOT NULL,
	`boost` double NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `playlist_weight_boosts_scope_day_article_id_pk` PRIMARY KEY(`scope`,`day`,`article_id`)
);
--> statement-breakpoint
INSERT IGNORE INTO `playlist_weight_boosts` (`scope`, `day`, `article_id`, `boost`) VALUES ('global', '', '60748a1fa8a9fcc1', 1000000);
--> statement-breakpoint
INSERT IGNORE INTO `playlist_weight_boosts` (`scope`, `day`, `article_id`, `boost`) VALUES ('daily', '2027-01-01', '4f59b30ebfd0bf52', 2000000);
