import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { repairPlansOf, today as dayOf } from '@jushuo/shared'
import type { RepairPlan, RepairResponse } from '@jushuo/shared'

import { db, type Executor } from '../db'
import { users } from '../db/schema'
import { spendCookies } from './cookies'
import { readCoveredDays } from './streak-days'
import { recordFilledDays, stateOf, streakView, updateStreakAfterFill } from './streak'
import type { User } from './user'

/**
 * ⭐⭐ **整段修复** —— 补历史遗漏段，**必须整段（连续漏读的一段）一起补**。
 *
 * ⚠️ 和补签的分工（prd §7.8）：
 *    · 补签：当前断档（lastReadDate → 今天），100 饼干/天，最多 3 天；
 *    · 修复：历史连续遗漏段，200 饼干/天，不能单日拆开，按「快速修复」方案一次补齐。
 *
 * ⚠️ 方案由 `@jushuo/shared/repair.ts` 的纯函数 `repairPlansOf` 现算；
 *    端侧只传「要修哪几天」(dates)，服务端重新校验它必须正好等于当前某个完整方案，
 *    不信任端侧传来的价格或目标连战天数。
 *
 * ⚠️ 全程一个事务：
 *    锁用户行 → 再算方案 → 扣饼干（幂等流水）→ 落覆盖日 → 更新连战。
 *    「扣饼干」与「落覆盖日 / 更新连战」必须原子，否则会出现付了钱没修复或白修。
 */

/** 当前可选的整段修复方案（最近的在前面） */
export async function readRepairPlans(userId: number, ex: Executor = db): Promise<RepairPlan[]> {
  const [row] = await ex
    .select({
      streakDays: users.streakDays,
      streakBest: users.streakBest,
      lastReadDate: users.lastReadDate,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!row) return []
  const state = {
    streakDays: row.streakDays,
    streakBest: row.streakBest,
    lastReadDate: row.lastReadDate,
  }
  const covered = await readCoveredDays(userId, undefined, ex)
  return repairPlansOf(state, covered.map((d) => d.date), { today: dayOf() })
}

function normalizeDatesInput(dates: string[]): string[] {
  const valid = dates.filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
  if (valid.length !== dates.length) return []
  return [...new Set(valid)].sort()
}

/** 方案幂等键：同一组要修的日期只会对应一笔扣款（sha256 正好 64 字符 = cookie_ledger.ref_id 长度） */
function repairRefIdOf(dates: string[]): string {
  return createHash('sha256').update(dates.join(',')).digest('hex')
}

export async function repairStreak(
  userId: number,
  datesInput: string[],
  now: Date = new Date(),
): Promise<RepairResponse> {
  const today = dayOf(now)
  const requested = normalizeDatesInput(datesInput)

  return db.transaction(async (tx) => {
    // 与补签/朗读抢同一行时按顺序来；方案必须基于锁定后的最新状态重新计算
    const [row] = await tx.select().from(users).where(eq(users.id, userId)).for('update').limit(1)
    if (!row) {
      const empty = { streakDays: 0, streakBest: 0, lastReadDate: null }
      return {
        ok: false,
        dates: requested,
        days: 0,
        cost: 0,
        shortfall: 0,
        restoredStreak: 0,
        streak: streakView(empty, today),
        reason: 'invalid-plan',
      } satisfies RepairResponse
    }

    const state = stateOf(row as User)
    const covered = await readCoveredDays(userId, undefined, tx)
    const plans = repairPlansOf(state, covered.map((d) => d.date), { today })
    const plan = plans.find(
      (p) =>
        p.dates.length === requested.length && p.dates.every((date, i) => date === requested[i]),
    )

    const fail = (
      reason: 'invalid-plan' | 'not-enough-cookies',
      detail?: RepairPlan,
      shortfall = 0,
    ): RepairResponse => ({
      ok: false,
      dates: detail?.dates ?? requested,
      days: detail?.days ?? 0,
      cost: detail?.cost ?? 0,
      shortfall,
      restoredStreak: detail?.restoredStreak ?? state.streakDays,
      streak: streakView(state, today),
      reason,
    })

    /** ⚠️ 只接受当前方案里的完整日期集合：单日、一部分、过期方案一律 invalid-plan */
    if (!plan) return fail('invalid-plan')

    const spent = await spendCookies(tx, {
      userId,
      amount: plan.cost,
      reason: 'streak_repair',
      refType: 'plan',
      // 同日同方案在流水上天然幂等（重复请求已先被方案校验挡住）
      refId: repairRefIdOf(plan.dates),
    })
    if (spent === 'insufficient') {
      return fail('not-enough-cookies', plan, Math.max(0, plan.cost - (row as User).cookies))
    }
    if (spent === 'duplicate') {
      /**
       * 能走到这里说明流水已有同一方案的扣款、但覆盖日没落全（异常状态）——
       * 回 invalid-plan 让用户刷新，不重复扣款也不假装成功。
       */
      return fail('invalid-plan', plan)
    }

    await recordFilledDays(tx, userId, plan.dates, 'repair')
    const streakBest = Math.max(state.streakBest, plan.restoredStreak)
    await updateStreakAfterFill(tx, userId, {
      streakDays: plan.restoredStreak,
      streakBest,
    })

    const after = { ...state, streakDays: plan.restoredStreak, streakBest }
    return {
      ok: true,
      dates: plan.dates,
      days: plan.days,
      cost: plan.cost,
      shortfall: 0,
      restoredStreak: plan.restoredStreak,
      streak: streakView(after, today),
    }
  })
}
