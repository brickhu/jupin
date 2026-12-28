import { addDays, daysBetween } from './day'
import type { StreakState } from './streak'

/**
 * ⭐ **补签** —— 断档之后花饼干把当前缺口填上。规格：prd §7.8。
 *
 * ⚠️ 它取代了原来的「解冻卡」（2026-10 整体作废）：道具补签要多一套
 *    「发卡 → 待领取 → 有效期 → 先到期先用」的机器，而它要做的事就是**花饼干**。
 *
 * ## 和「整段修复」的分工
 *
 * · 补签：当前断档（lastReadDate 到昨天之间缺的天），时间敏感，**100 饼干/天**；
 * · 修复：历史连续遗漏段，**必须整段一起补**，**200 饼干/天**（见 repair.ts）。
 *   两者都要求用户主动付饼干；修复不是单日修复。
 */

/**
 * ⭐ 补一天要多少饼干。
 *
 * ⚠️ 用户 2026-12-28 定：**100 饼干 / 天**（按天等差）。
 *    补签补回的天**照常计入连战**（`newStreakDays`），不是只把 lastReadDate 挪一格。
 */
export const COOKIES_PER_MAKEUP_DAY = 100

/**
 * ⭐ 最多能补几天。
 *
 * ⚠️ 它是**天数上限**，不是价格上限（prd §7.8）：
 *    断 4 天以上只能重来 —— 而重来没那么痛，因为 `streakBest` 不受影响。
 */
export const MAX_MAKEUP_DAYS = 3

/**
 * ⭐ **补 `gapDays` 天要花多少饼干** —— 100 × 天数（1 / 2 / 3 天 → 100 / 200 / 300）。
 *
 * ⚠️ 超过上限的天数夹到上限（3 天以上不涨价）；能不能补仍由 `makeupEligibilityOf` 判。
 * @param gapDays 缺口天数（中间空着几天）。0 或负数 = 没断档 ⇒ 0
 */
export function makeupCostOf(gapDays: number): number {
  if (!Number.isFinite(gapDays) || gapDays <= 0) return 0
  const d = Math.min(Math.floor(gapDays), MAX_MAKEUP_DAYS)
  return COOKIES_PER_MAKEUP_DAY * d
}

/** 补不了的原因 —— 端侧据此说一句**能行动**的话，而不是"补签失败" */
export type MakeupBlockReason =
  /** 今天已经读过了：缺口要在今天读**之前**补 */
  | 'already-read-today'
  /** 没断档（昨天读过 / 从没读过）—— 不需要补 */
  | 'no-gap'
  /** 断太久，超过上限 —— 只能重来 */
  | 'too-long'

export interface MakeupEligibility {
  /** 能不能补 */
  ok: boolean
  /** 缺口几天（0 = 没断档） */
  gapDays: number
  /** 要花多少饼干（ok=false 时也会给，用于把"要多少"摆给用户看） */
  cost: number
  /** ok=false 时说明为什么 */
  reason?: MakeupBlockReason
  /**
   * 缺口对应的日期（升序，`YYYY-MM-DD`）—— 补签页的日期轴要用它。
   * 不能补时为空数组（不把大区间展开）。
   */
  gapDates: string[]
  /**
   * 补完之后 `lastReadDate` 应该被推到哪一天（= 昨天）。
   *
   * ⚠️ 只推到最后读的那天的**次日**、而不是"今天"：
   *    补签只填缺口，**今天还得真读一句**才会 +1（见 prd §7.8）。
   */
  newLastReadDate?: string
  /** 补完之后（读今天之前）的连战天数 = 原连战 + 补回的天 */
  newStreakDays?: number
  /** 补完之后的历史最长 = max(原最长, newStreakDays) */
  newStreakBest?: number
}

/** 当前缺口对应的日期列表（升序）：today-gapDays … today-1 */
export function makeupGapDatesOf(today: string, gapDays: number): string[] {
  const n = Math.max(0, Math.floor(gapDays))
  const dates: string[] = []
  for (let i = n; i >= 1; i--) dates.push(addDays(today, -i))
  return dates
}

/**
 * ⭐⭐ **现在能不能补签、要花多少** —— 纯函数，给定 streak 状态与"今天"。
 *
 * ~~~
 * gap = daysBetween(lastReadDate, today) − 1       ← 中间空着的天数
 *   gap ≤ 0            → no-gap（昨天读过 / 从没读过）
 *   gap > MAX          → too-long
 *   lastReadDate=今天  → already-read-today
 * ~~~
 *
 * ⚠️⚠️ **判据是"今天还没读"**，不是"昨天没读"：
 *    补签必须在**今天读之前**做。
 *
 * @param today 'YYYY-MM-DD'，**必须**来自 day.ts 的 today()
 */
export function makeupEligibilityOf(state: StreakState, today: string): MakeupEligibility {
  const nope = (reason: MakeupBlockReason, gapDays = 0): MakeupEligibility => ({
    ok: false,
    gapDays,
    cost: makeupCostOf(gapDays),
    reason,
    gapDates: [],
  })

  // ① 从没读过 —— 没有连战可救
  if (state.lastReadDate === null) return nope('no-gap')

  // ② 今天已经读过 —— 缺口没得补了（补签要在读之前做）
  if (state.lastReadDate === today) return nope('already-read-today')

  // ③ lastReadDate 落在未来（时钟回拨）—— 当成"没断档"，不给他花冤枉钱
  const elapsed = daysBetween(state.lastReadDate, today)
  if (elapsed <= 0) return nope('no-gap')

  const gapDays = elapsed - 1

  // ④ 昨天读过 ⇒ 没缺口（天天来的人不需要这个功能）
  if (gapDays <= 0) return nope('no-gap')

  // ⑤ 断太久 ⇒ 重来。⚠️ 这里**不报错**，端侧要把它说成"新的开始"而不是失败
  if (gapDays > MAX_MAKEUP_DAYS) return nope('too-long', gapDays)

  const newStreakDays = state.streakDays + gapDays
  return {
    ok: true,
    gapDays,
    cost: makeupCostOf(gapDays),
    gapDates: makeupGapDatesOf(today, gapDays),
    newLastReadDate: addDays(today, -1),
    /**
     * ⭐ 补签补回的天照常计入连战（prd §7.8）：断 3 天补上后从 30 → 33，
     *    今天再读一句 → 34。
     */
    newStreakDays,
    newStreakBest: Math.max(state.streakBest, newStreakDays),
  }
}

/**
 * ⭐ 补签当天的总账 = 补签本身（饼干）。
 * ⚠️ 补签只花饼干，不再叠加「当天还要读一句」的能量。
 */
export function makeupTotalCostOf(gapDays: number): number {
  return makeupCostOf(gapDays)
}
