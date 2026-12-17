import { isNotNull } from 'drizzle-orm'

import { submissions } from '../db/schema'

/**
 * ⭐⭐ **「这一条提交算不算战绩」的唯一判据**（用户 2026-12-18 定：出分和提交战果拆开）。
 *
 * **确认才算数**：只有 `confirmed_at` 已经写上的 submission 才进入
 * 「我的最高分 / 参与记录 / 榜单 / 前高 / 饼干分位」。
 * 出分只是拿到成绩单（可以看、可以待确认），用户点「更新最佳」或「保留最佳」
 * 确认之后才结算成战果。
 *
 * ⚠️⚠️ **判据只此一处，谁也不许把这行条件抄到自己的 where 里**。
 *    抄一份的症状很隐蔽：**两处口径不同**，于是"明明超越了却显示没超越"、
 *    "战绩涨了但榜单没动"这类**数字对不上**的问题 ——
 *    不报错、类型不报错、测试也未必红。
 *
 * ⚠️ 调用方：`participations.ts` 的 `scoredOf`（参与记录/榜单）、
 *    `leaderboard.ts` 的 `getBestExcluding`（面板上的"前高"）、
 *    `cookies.ts` 的 `highestInSentence` / `arenaSnapshot`。
 *    由 `confirm-semantics.test.ts` 盯着"别绕开它自己写条件"。
 */
export function countedAsRecord() {
  return isNotNull(submissions.confirmedAt)
}
