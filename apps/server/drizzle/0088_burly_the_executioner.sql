ALTER TABLE `articles` MODIFY COLUMN `difficulty` varchar(8);--> statement-breakpoint
ALTER TABLE `articles` ADD `lang` varchar(8) DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE `articles` ADD `tips` json;--> statement-breakpoint
ALTER TABLE `articles` ADD `audios` json;
--> statement-breakpoint
UPDATE `articles` SET `difficulty` = CASE `difficulty`
  WHEN '0' THEN 'A1' WHEN '1' THEN 'A2' WHEN '2' THEN 'B1'
  WHEN '3' THEN 'B2' WHEN '4' THEN 'C1' WHEN '5' THEN 'C2'
  ELSE NULL END;--> statement-breakpoint
UPDATE `articles` SET `advice` = NULL WHERE `advice` = '';--> statement-breakpoint
UPDATE `articles` SET `tips` = JSON_ARRAY(JSON_OBJECT('kind', 'reading', 'text', `advice`))
  WHERE `advice` IS NOT NULL;--> statement-breakpoint
UPDATE `articles` SET `audios` = JSON_ARRAY();--> statement-breakpoint
UPDATE `articles` SET `audios` = JSON_ARRAY_APPEND(`audios`, '$', JSON_OBJECT(
  'voice', 'Betty_v3.1',
  'key', `standard_audio_us`,
  'durationMs', `standard_audio_ms_us`,
  'timing', `timing`
)) WHERE `standard_audio_us` IS NOT NULL;--> statement-breakpoint
UPDATE `articles` SET `audios` = JSON_ARRAY_APPEND(`audios`, '$', JSON_OBJECT(
  'voice', 'Eric_v3.1',
  'key', `standard_audio_uk`,
  'durationMs', `standard_audio_ms_uk`,
  'timing', CASE WHEN `standard_audio_us` IS NULL THEN `timing` ELSE NULL END
)) WHERE `standard_audio_uk` IS NOT NULL;
