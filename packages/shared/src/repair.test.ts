import { describe, expect, it } from 'vitest'
import { addDays } from './day'
import {
  COOKIES_PER_REPAIR_DAY,
  MAX_REPAIR_PLANS,
  REPAIR_LOOKBACK_DAYS,
  repairPlansOf,
} from './repair'
import type { StreakState } from './streak'

/** 闭区间 [from, to] 的所有日期 */
function days(from: string, to: string): string[] {
  const out: string[] = []
  let d = from
  while (d <= to) {
    out.push(d)
    d = addDays(d, 1)
  }
  return out
}

/**
 * 设计稿里的示例用户：
 *   10/29–11/24 读 27 天；11/25–27 漏 3 天；
 *   11/28–12/17 读 20 天；12/18–19 漏 2 天；
 *   12/20–27 读 8 天；今天 12/28 还没读。
 */
const covered = [
  ...days('2026-10-29', '2026-11-24'),
  ...days('2026-11-28', '2026-12-17'),
  ...days('2026-12-20', '2026-12-27'),
]
const STATE: StreakState = { streakDays: 8, streakBest: 27, lastReadDate: '2026-12-27' }

describe('repairPlansOf —— 整段修复方案', () => {
  it('⭐ 两个累计方案：2 天 → 30 天，5 天 → 60 天', () => {
    const plans = repairPlansOf(STATE, covered)
    expect(plans).toHaveLength(2)

    expect(plans[0]).toEqual({
      dates: ['2026-12-18', '2026-12-19'],
      days: 2,
      cost: 400,
      restoredStreak: 30,
    })
    expect(plans[1]).toEqual({
      dates: ['2026-11-25', '2026-11-26', '2026-11-27', '2026-12-18', '2026-12-19'],
      days: 5,
      cost: 1000,
      restoredStreak: 60,
    })
  })

  it('⭐ 绝不生成单日方案 —— 漏两天必须两天一起修', () => {
    for (const plan of repairPlansOf(STATE, covered)) {
      expect(plan.days).toBe(plan.dates.length)
      // 12/18 和 12/19 是同一段连续遗漏：只出现在一起
      expect(plan.dates.includes('2026-12-18')).toBe(plan.dates.includes('2026-12-19'))
    }
  })

  it('价格固定 200 饼干/天（不做日期梯队）', () => {
    expect(COOKIES_PER_REPAIR_DAY).toBe(200)
    for (const plan of repairPlansOf(STATE, covered)) {
      expect(plan.cost).toBe(plan.days * 200)
    }
  })

  it('没有当前连战 / 没有任何历史空隙 ⇒ 无方案', () => {
    expect(repairPlansOf({ streakDays: 0, streakBest: 0, lastReadDate: null }, covered)).toEqual([])
    const full = days('2026-12-01', '2026-12-27')
    expect(repairPlansOf({ streakDays: 27, streakBest: 27, lastReadDate: '2026-12-27' }, full)).toEqual([])
  })

  it('没有更早的连续段时，不把「空历史」当可修复段', () => {
    const onlyRecent = days('2026-12-20', '2026-12-27')
    expect(repairPlansOf(STATE, onlyRecent)).toEqual([])
  })

  it('当前连战的覆盖比 streakDays 长（旧数据）时也能从真实段首往前看', () => {
    // 状态仍写 8 天，但实际记录了 12/18–27 连续 10 天（假设旧补签没落库但读记录在）
    const history = [...days('2026-12-18', '2026-12-27'), ...days('2026-12-01', '2026-12-10')]
    const plans = repairPlansOf({ ...STATE, lastReadDate: '2026-12-27' }, history)
    // 当前段 10 天；11 号起是 7 天遗漏；接上 12/01–10 的 10 天 → 27 天
    expect(plans[0]).toEqual({
      dates: days('2026-12-11', '2026-12-17'),
      days: 7,
      cost: 1400,
      restoredStreak: 27,
    })
  })

  it('只返回最近的 maxPlans 档', () => {
    expect(MAX_REPAIR_PLANS).toBeGreaterThanOrEqual(2)
    expect(repairPlansOf(STATE, covered, { maxPlans: 1 })).toHaveLength(1)
    expect(repairPlansOf(STATE, covered, { maxPlans: 0 })).toEqual([])
  })

  it('⭐ 修复窗口只有最近 60 天（从服务端今天起算），不能无止境修复', () => {
    expect(REPAIR_LOOKBACK_DAYS).toBe(60)
    // 今天 = 12/28 时，窗口最早 10/29：示例的两档都还在
    expect(repairPlansOf(STATE, covered, { today: '2026-12-28' })).toHaveLength(2)
    // 到了 2 月：更早的 11/25–27 段已超出窗口，只剩最近的 12/18–19（→30 天）
    const late = repairPlansOf(STATE, covered, { today: '2027-02-01' })
    expect(late).toHaveLength(1)
    expect(late[0]?.dates).toEqual(['2026-12-18', '2026-12-19'])
    // 3 月后连最近的缺口也超出窗口 ⇒ 不能再修复历史
    expect(repairPlansOf(STATE, covered, { today: '2027-03-01' })).toEqual([])
  })
})
