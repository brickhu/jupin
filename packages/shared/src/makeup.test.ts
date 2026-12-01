import { describe, expect, it } from 'vitest'
import { addDays } from './day'
import {
  COOKIES_PER_MAKEUP_DAY,
  MAX_MAKEUP_DAYS,
  makeupCostOf,
  makeupEligibilityOf,
  makeupTotalCostOf,
} from './makeup'
import type { StreakState } from './streak'

const TODAY = '2026-10-06'
/** lastReadDate 是 N 天前；streakDays 随便给个数，补签不该动它 */
const readDaysAgo = (n: number): StreakState => ({
  streakDays: 30,
  streakBest: 47,
  lastReadDate: addDays(TODAY, -n),
})

describe('makeupCostOf —— 梯级 500 / 1500 / 2500', () => {
  it('1 天 500 / 2 天 1500 / 3 天 2500', () => {
    expect([1, 2, 3].map(makeupCostOf)).toEqual([500, 1500, 2500])
  })

  it('单日基准 = 500 饼干', () => {
    expect(COOKIES_PER_MAKEUP_DAY).toBe(500)
  })

  it('没断档（0 / 负数 / 脏数据）⇒ 0', () => {
    expect(makeupCostOf(0)).toBe(0)
    expect(makeupCostOf(-1)).toBe(0)
    expect(makeupCostOf(Number.NaN)).toBe(0)
  })

  it('⚠️ 超过上限的天数**被夹到上限**，不是线性增长（3 天以上不涨价）', () => {
    expect(makeupCostOf(4)).toBe(2500)
    expect(makeupCostOf(100)).toBe(2500)
  })
})

describe('makeupEligibilityOf —— 什么时候能补', () => {
  it('⭐ 断 1 天、今天还没读 ⇒ 能补，3 点', () => {
    const e = makeupEligibilityOf(readDaysAgo(2), TODAY)
    expect(e.ok).toBe(true)
    expect(e.gapDays).toBe(1)
    expect(e.cost).toBe(500)
  })

  it('⭐ 断 3 天（上限）⇒ 能补，9 点', () => {
    const e = makeupEligibilityOf(readDaysAgo(4), TODAY)
    expect(e.ok).toBe(true)
    expect(e.gapDays).toBe(3)
    expect(e.cost).toBe(2500)
  })

  it('⚠️ 断 4 天 ⇒ too-long（只能重来，端侧要说成"新的开始"）', () => {
    const e = makeupEligibilityOf(readDaysAgo(5), TODAY)
    expect(e.ok).toBe(false)
    expect(e.reason).toBe('too-long')
    expect(e.gapDays).toBe(4)
  })

  it('⚠️⚠️ 今天已经读过 ⇒ already-read-today（缺口要在读之前补）', () => {
    const e = makeupEligibilityOf({ streakDays: 1, streakBest: 47, lastReadDate: TODAY }, TODAY)
    expect(e.ok).toBe(false)
    expect(e.reason).toBe('already-read-today')
  })

  it('昨天刚读过 ⇒ no-gap（天天来的人用不到这个功能）', () => {
    const e = makeupEligibilityOf(readDaysAgo(1), TODAY)
    expect(e.ok).toBe(false)
    expect(e.reason).toBe('no-gap')
  })

  it('从没读过 ⇒ no-gap（没有连战可救）', () => {
    const e = makeupEligibilityOf({ streakDays: 0, streakBest: 0, lastReadDate: null }, TODAY)
    expect(e.ok).toBe(false)
    expect(e.reason).toBe('no-gap')
  })

  it('⚠️ lastReadDate 在未来（时钟回拨）⇒ no-gap，不让他花冤枉钱', () => {
    const e = makeupEligibilityOf(
      { streakDays: 5, streakBest: 5, lastReadDate: addDays(TODAY, 3) },
      TODAY,
    )
    expect(e.ok).toBe(false)
    expect(e.reason).toBe('no-gap')
  })
})

describe('⭐ 补完之后的状态 —— 补签本身不加天数', () => {
  it('newLastReadDate 是**昨天**，不是今天', () => {
    const e = makeupEligibilityOf(readDaysAgo(3), TODAY)
    expect(e.newLastReadDate).toBe(addDays(TODAY, -1))
  })

  it('⭐⭐ 因为推到昨天，`applyRead(今天)` 就会算成"续上" —— 这才是接上了', async () => {
    const { applyRead } = await import('./streak')
    const before = makeupEligibilityOf(readDaysAgo(4), TODAY) // 断 3 天，streakDays 30
    const made = { ...readDaysAgo(4), lastReadDate: before.newLastReadDate as string }
    const after = applyRead(made, TODAY)
    expect(after.streakDays, '补完之后读今天 = 续上，不是归 1').toBe(31)
    expect(after.counted).toBe(true)
  })

  it('⚠️ 而**不补**直接读今天 ⇒ 归 1（这就是补签要救的东西）', async () => {
    const { applyRead } = await import('./streak')
    expect(applyRead(readDaysAgo(4), TODAY).streakDays).toBe(1)
  })

  it('streakBest 不受断档影响（所以"重来"没那么痛）', () => {
    const e = makeupEligibilityOf(readDaysAgo(4), TODAY)
    expect(e.ok).toBe(true)
    expect(readDaysAgo(4).streakBest).toBe(47)
  })
})

describe('makeupTotalCostOf —— 补签当天的总账', () => {
  it('只算补签本身（饼干），不再叠加当天读一句的能量', () => {
    expect(makeupTotalCostOf(1)).toBe(500)
    expect(makeupTotalCostOf(3)).toBe(2500)
  })
})
