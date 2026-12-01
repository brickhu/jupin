-- ⭐ 标准音的**表达档位**（`calm` / `warm` / …，见 shared 的 delivery.ts）。
--
-- ⚠️ 可空：老内容没有这一档，也不补默认 —— 空着就是"不加标签"，
--    即合成出来与这一列出现之前完全一样（不会把老句子的音念坏）。
-- ⚠️ 它只喂 TTS（不进公开接口、不展示给用户），是标准音生产的输入。
ALTER TABLE `articles` ADD `delivery` varchar(16);
