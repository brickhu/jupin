-- ⭐ 删除「逐轮 AI 总结」两列（竞技档案页那段画像已整体下线）。
--
-- ⚠️ 这是**不可逆**的数据删除：历史总结文本会一起没。端侧早已不读它们。
-- ⚠️ 两列一起删：`summary_state` 只是那段文本的生成状态，文本没了它就没有意义。
ALTER TABLE `participations`
  DROP COLUMN `ai_summary`,
  DROP COLUMN `summary_state`;
