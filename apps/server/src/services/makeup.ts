import type { MakeupBlockReason, MakeupFailureReason, MakeupResponse } from '@jushuo/shared'
import { makeupEligibilityOf, makeupTotalCostOf, today as dayOf } from '@jushuo/shared'
import { eq } from 'drizzle-orm'

import { db } from '../db'
import { users } from '../db/schema'
import { spendCookies } from './cookies'
import { recordFilledDays, stateOf, streakView, updateStreakAfterFill } from './streak'
import type { User } from './user'

/**
 * ⭐ **补签** —— 断档之后花饼干把当前缺口填上。规格：prd §7.8。
 *
 * 算法（能不能补、要花多少、缺口日期、补完后连战天数）全在
 * `@jushuo/shared/makeup.ts` 的纯函数里，这里只负责**取数、扣饼干、落库**。
 *
 * ⚠️ 和整段修复（services/repair.ts）是两条路：
 *    · 补签：当前断档，100 饼干/天，最多 3 天，入口在首页录音按钮；
 *    · 修复：历史遗漏段整段补，200 饼干/天，入口在连战日历。
 *
 * ⚠️ 补签补回的天**计入连战**（`newStreakDays`），且要落进 `streak_filled_days`：
 *    否则日历、下一次修复方案会看不到这些天。今天读之前补签，今天仍要再读一句。
 */
export type MakeupResult = MakeupResponse
type MakeupFailure = MakeupFailureReason

/**
 * ⭐⭐ **补签** —— 校验 → 扣饼干 → 记录覆盖日 → 更新连战。**全程一个事务**。
 *
 * ⚠️ 幂等：流水用 `reason='streak_makeup' + refType='day' + refId=今天`，
 *    同一天只会有一笔（`unique(reason, ref_type, ref_id, user_id)` 兜底）。
 */
export async function makeUpStreak(userId: number, now: Date = new Date()): Promise<MakeupResult> {
  const today = dayOf(now)

  return db.transaction(async (tx) => {
    // 行锁：与 recordRead 抢同一行时按顺序来
    const [row] = await tx.select().from(users).where(eq(users.id, userId)).for('update').limit(1)

    /**
     * ⚠️ 余额直接用事务里已经锁住的那行（`row.cookies`）—— 不要在事务里再调带独立事务的
     *    读方法，否则会去锁同一行导致死锁。
     */
    const fail = (reason: MakeupFailure, gapDays: number, cost: number): MakeupResult => {
      const cookies = row ? (row as User).cookies : 0
      return {
        ok: false,
        gapDays,
        cost,
        totalCost: makeupTotalCostOf(gapDays),
        shortfall: reason === 'not-enough-cookies' ? Math.max(0, cost - cookies) : 0,
        streak: row
          ? streakView(stateOf(row as User), today)
          : streakView({ streakDays: 0, streakBest: 0, lastReadDate: null }, today),
        reason,
      }
    }

    if (!row) return fail('no-gap', 0, 0)

    const state = stateOf(row as User)
    const eligibility = makeupEligibilityOf(state, today)

    if (!eligibility.ok) {
      return fail(eligibility.reason as MakeupBlockReason, eligibility.gapDays, eligibility.cost)
    }

    const spent = await spendCookies(tx, {
      userId,
      amount: eligibility.cost,
      reason: 'streak_makeup',
      refType: 'day',
      // ⚠️ refId 用**今天**：一天只能补一次（同一天重复点由流水唯一键挡住）
      refId: today,
    })

    if (spent === 'duplicate') return fail('no-gap', eligibility.gapDays, eligibility.cost)
    if (spent === 'insufficient') {
      return fail('not-enough-cookies', eligibility.gapDays, eligibility.cost)
    }

    const newStreakDays = eligibility.newStreakDays as number
    const newStreakBest = eligibility.newStreakBest as number
    const newLastReadDate = eligibility.newLastReadDate as string

    // 覆盖日 + 连战状态必须与扣饼干同一个事务
    await recordFilledDays(tx, userId, eligibility.gapDates, 'makeup')
    await updateStreakAfterFill(tx, userId, {
      streakDays: newStreakDays,
      streakBest: newStreakBest,
      lastReadDate: newLastReadDate,
    })

    const after: StreakViewState = {
      ...state,
      streakDays: newStreakDays,
      streakBest: newStreakBest,
      lastReadDate: newLastReadDate,
    }

    return {
      ok: true,
      gapDays: eligibility.gapDays,
      cost: eligibility.cost,
      totalCost: makeupTotalCostOf(eligibility.gapDays),
      shortfall: 0,
      streak: streakView(after, today),
    }
  })
}

type StreakViewState = ReturnType<typeof stateOf>
