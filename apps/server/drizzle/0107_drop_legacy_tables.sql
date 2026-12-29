-- B500：旧会员 / AI 点评 / 生词小考表与 users 两个旧列已归档并删除。
-- 执行前先在目标环境运行 APP_ENV=<env> pnpm db:archive-legacy --apply --out=<受控路径>；
-- 行数、保留决定与输出文件要求见 docs/ops/deploy.md §15。
DROP TABLE `reviews`;--> statement-breakpoint
DROP TABLE `subscriptions`;--> statement-breakpoint
DROP TABLE `vocab_exams`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `unionid`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `member_until`;
