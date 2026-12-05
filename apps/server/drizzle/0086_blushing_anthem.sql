ALTER TABLE `users` ADD `energy_infinite_until` datetime(3);
--> statement-breakpoint
/**
 * ⭐ 一次性「买 N% 能量」的三档商品下线（2026-12 改卖无限能量包，prd §7.7）。
 * ⚠️ 只改 enabled，不删行：历史订单还要能按商品码查得到（findGoods 刻意不过滤 enabled）。
 * ⚠️ 新库里没有这三行，这条 UPDATE 命中 0 行是正常的。
 */
UPDATE `goods` SET `enabled` = 0 WHERE `code` IN ('energy_10', 'energy_300', 'energy_3000');