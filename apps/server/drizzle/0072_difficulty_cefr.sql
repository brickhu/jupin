-- ⭐ 难度改 CEFR 六档：把存量 `difficulty` 按 `scores` 重算（旧的 4 档 → 新的 0–5）。
--
-- 旧口径：score 落在 1–5，切分点 2.5 / 3.5 / 4.5 ⇒ 0 初级 / 1 中级 / 2 高级 / 3 专家。
-- 新口径：判据分 1–6、score 落在 1–6，切分点 1.5 / 2.5 / 3.5 / 4.5 / 5.5
--         ⇒ 0 A1 / 1 A2 / 2 B1 / 3 B2 / 4 C1 / 5 C2。
--
-- ⚠️ 只改**派生列**：`scores` 不动（它是源，且旧的 1–5 分在新口径里仍然是合法的 1–5）。
-- ⚠️ 等价于 `difficultyFromScores`：level = FLOOR(score − 0.5)，再夹到 0…5。
-- ⚠️ 老内容不会凭空变成 C2：C2 要 score ≥ 5.5，只有新判据（某一维给 6）才够得到。
UPDATE `articles`
SET `difficulty` = CASE
  WHEN `scores` IS NULL THEN NULL
  ELSE LEAST(5, GREATEST(0, FLOOR(
    (5 * CAST(JSON_EXTRACT(`scores`, '$[0]') AS SIGNED)
     + 3 * CAST(JSON_EXTRACT(`scores`, '$[1]') AS SIGNED)
     + 2 * CAST(JSON_EXTRACT(`scores`, '$[2]') AS SIGNED)) / 10 - 0.5)))
END;
