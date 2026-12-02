-- ⭐ 老句库那条音频**就是美音**（2026-12 用户定）：直接改名到 `standard_audio_us`。
--
-- ⚠️ 不重生成、不重命名文件：美音的 key 仍是 `content/audio/{id}.mp3`（老文件原地就是它）。
-- ⚠️ 删掉旧列之后，"通用音"这个概念就没了 —— 回退链是 **首选口音 → 另一种口音**
--    （库里只有一种就用那唯一的一种），见 shared/audio-choice.ts 与 prd §8.2。
UPDATE `articles` SET `standard_audio_us` = `standard_audio` WHERE `standard_audio` IS NOT NULL;--> statement-breakpoint
UPDATE `articles` SET `standard_audio_ms_us` = `standard_audio_ms` WHERE `standard_audio_ms` IS NOT NULL;--> statement-breakpoint
ALTER TABLE `articles` DROP COLUMN `standard_audio`;--> statement-breakpoint
ALTER TABLE `articles` DROP COLUMN `standard_audio_ms`;
