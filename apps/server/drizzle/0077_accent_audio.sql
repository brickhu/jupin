-- ⭐ 双口音标准音（2026-12 用户定，prd §8.2）：新内容一条美音、一条英音。
--
-- ⚠️ `standard_audio` / `standard_audio_ms` **保留**，它们成为"通用音"：
--    老句库不重生成（只剩这一条），端侧回退链的最后一步就是它。删了老句子就没声音。
-- ⚠️ 两个口音**共用同一条 instruction**，差别只在音色；时长各自量、各自存。
ALTER TABLE `articles` ADD `standard_audio_us` varchar(512);--> statement-breakpoint
ALTER TABLE `articles` ADD `standard_audio_uk` varchar(512);--> statement-breakpoint
ALTER TABLE `articles` ADD `standard_audio_ms_us` int;--> statement-breakpoint
ALTER TABLE `articles` ADD `standard_audio_ms_uk` int;
