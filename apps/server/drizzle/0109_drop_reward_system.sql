-- B502：删除休眠的奖励系统表。迁移前已记录本地行数：
-- reward_rules 1 行（sentence_top_record，enabled=0，从未启用）；reward_grants 0 行。
-- 无历史奖励账务需要归档；本迁移只删表，不改写其他数据。
DROP TABLE `reward_grants`;--> statement-breakpoint
DROP TABLE `reward_rules`;
