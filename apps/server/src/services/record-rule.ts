import { eq } from 'drizzle-orm'

import { submissions } from '../db/schema'

/**
 * ⭐⭐ **「这一条提交算不算战绩」的唯一判据**（用户 2026-12-08 定）。
 *
 * **出分即算数**：`status='scored'` 的提交立刻参与"我的最高分 / 参与记录 / 榜单"，
 * 不需要用户再点确认。
 * 确认（`confirmed_at`）**只是 submission 上的状态标注**，它的用途是：
 *   · 提醒用户"还有一条待确认"；
 *   · 用户手工确认后才发饼干、并清理掉分低那份的录音。
 *
 * ⚠️⚠️ **判据只此一处，谁也不许把这行条件抄到自己的 where 里**。
 *    抄一份的症状很隐蔽：**两处口径不同**，于是"明明超越了却显示没超越"、
 *    "战绩涨了但榜单没动"这类**数字对不上**的问题 ——
 *    不报错、类型不报错、测试也未必红。
 *    （真实发生过：`participations.scoredOf` 过滤了 confirmed，而 `getBestExcluding`
 *      没过滤 ⇒ 出分面板拿一个**没算数的分**当"前高"，于是永远显示「保留战绩」。）
 *
 * ⚠️ 目前两个调用方：`participations.ts` 的 `scoredOf`（参与记录/榜单）
 *    与 `leaderboard.ts` 的 `getBestExcluding`（面板上的"前高"）。
 *    由 `record-rule.test.ts` 盯着"别绕开它自己写条件"。
 */
export function countedAsRecord() {
  return eq(submissions.status, 'scored')
}
