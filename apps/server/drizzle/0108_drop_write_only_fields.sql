-- B501：只写不读字段治理（无业务读取端）。确认状态只以 pending_submission_id /
-- best_submission_id / confirmed_at 为准；本迁移只删列与索引，不改写任何数据行。
DROP INDEX `cookie_ledger_participation_idx` ON `cookie_ledger`;--> statement-breakpoint
ALTER TABLE `cookie_ledger` DROP COLUMN `participation_id`;--> statement-breakpoint
ALTER TABLE `participations` DROP COLUMN `audio_key`;--> statement-breakpoint
ALTER TABLE `participations` DROP COLUMN `word_stats`;--> statement-breakpoint
ALTER TABLE `participations` DROP COLUMN `error_stats`;--> statement-breakpoint
ALTER TABLE `participations` DROP COLUMN `last_rank_count`;--> statement-breakpoint
ALTER TABLE `participations` DROP COLUMN `status`;--> statement-breakpoint
ALTER TABLE `submissions` DROP COLUMN `audio_bytes`;--> statement-breakpoint
ALTER TABLE `submissions` DROP COLUMN `points_meta`;--> statement-breakpoint
ALTER TABLE `submissions` DROP COLUMN `energy_state`;--> statement-breakpoint
ALTER TABLE `vocab_reviews` DROP COLUMN `was_due`;--> statement-breakpoint
ALTER TABLE `vocab_reviews` DROP COLUMN `reward`;
