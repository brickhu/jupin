-- ⭐ 标准音的**念法指令**（一句自然语言，≤100 字符，规则见 shared/instruction.ts）。
--
-- ⚠️ 取代 0075 的 `delivery`（七档枚举）：用户 2026-12 定「按句意由 LLM 写一句指令」。
--    枚举太粗，且每句的情绪差异只能靠人维护一张词表 —— 而那正是我们要避免的第二份真相。
-- ⚠️ 可空：空 = 不加指令（中性朗读），不补默认值。
ALTER TABLE `articles` ADD `instruction` varchar(200);--> statement-breakpoint
ALTER TABLE `articles` DROP COLUMN `delivery`;
