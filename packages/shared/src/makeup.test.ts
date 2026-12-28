import { describe, expect, it } from 'vitest'
import { addDays } from './day'
import {
  COOKIES_PER_MAKEUP_DAY,
  MAX_MAKEUP_DAYS,
  makeupCostOf,
  makeupEligibilityOf,
  makeupGapDatesOf,
  makeupTotalCostOf,
} from './makeup'
import { applyRead } from './streak'
import type { StreakState } from './streak'

const TODAY = '2026-10-06'
/** lastReadDate 是 N 天前；streakDays 随便给个数，补签不该动它 */
const readDaysAgo = (n: number): StreakState => ({
  streakDays: 30,
  streakBest: 47,
  lastReadDate: addDays(TODAY, -n),
})

describe('makeupCostOf —— 100 饼干 / 天', () => {
  it('1 天 100 / 2 天 200 / 3 天 300', () => {
    expect([1, 2, 3].map(makeupCostOf)).toEqual([100, 200, 300])
  })

  it('单日基准 = 100 饼干', () => {
    expect(COOKIES_PER_MAKEUP_DAY).toBe(100)
  })

  it('没断档（0 / 负数 / 脏数据）⇒ 0', () => {
    expect(makeupCostOf(0)).toBe(0)
    expect(makeupCostOf(-1)).toBe(0)
    expect(makeupCostOf(Number.NaN)).toBe(0)
  })

  it('⚠️ 超过上限的天数夹到上限（3 天以上不涨价）', () => {
    expect(makeupCostOf(4)).toBe(300)
    expect(makeupCostOf(100)).toBe(300)
  })
})

describe('makeupEligibilityOf —— 什么时候能补', () => {
  it('断 1 天、今天还没读 ⇒ 能补，100 饼干', () => {
    const e = makeupEligibilityOf(readDaysAgo(2), TODAY)
    expect(e.ok).toBe(true)
    expect(e.gapDays).toBe(1)
    expect(e.cost).toBe(100)
    expect(e.gapDates).toEqual(['2026-10-05'])
  })

  it('补签最多 3 天', () => {
    expect(MAX_MAKEUP_DAYS).toBe(3)
  })

  it('断 3 天（上限）⇒ 能补，300 饼干', () => {
    const e = makeupEligibilityOf(readDaysAgo(4), TODAY)
    expect(e.ok).toBe(true)
    expect(e.gapDays).toBe(3)
    expect(e.cost).toBe(300)
    expect(e.gapDates).toEqual(['2026-10-03', '2026-10-04', '2026-10-05'])
  })

  it('断 4 天 ⇒ too-long（只能重来，端侧要说成"新的开始"）', () => {
    const e = makeupEligibilityOf(readDaysAgo(5), TODAY)
    expect(e.ok).toBe(false)
    expect(e.reason).toBe('too-long')
    expect(e.gapDays).toBe(4)
    expect(e.gapDates).toEqual([])
  })

  it('今天已经读过 ⇒ already-read-today（缺口要在读之前补）', () => {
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

  it('lastReadDate 在未来（时钟回拨）⇒ no-gap，不让他花冤枉钱', () => {
    const e = makeupEligibilityOf(
      { streakDays: 5, streakBest: 5, lastReadDate: addDays(TODAY, 3) },
      TODAY,
    )
    expect(e.ok).toBe(false)
    expect(e.reason).toBe('no-gap')
  })
})

describe('补完之后的状态 —— 补回的天计入连战', () => {
  it('newLastReadDate 是昨天，不是今天', () => {
    const e = makeupEligibilityOf(readDaysAgo(3), TODAY)
    expect(e.newLastReadDate).toBe(addDays(TODAY, -1))
  })

  it('补 2 天后连战从 30 → 32，历史最长同步保持更大值', () => {
    const e = makeupEligibilityOf(readDaysAgo(3), TODAY)
    expect(e.gapDays).toBe(2)
    expect(e.newStreakDays).toBe(32)
    expect(e.newStreakBest).toBe(47)
  })

  it('补签后今天再读一句 ⇒ 续上：30 + 2 + 1 = 33（不是归 1）', () => {
    const before = readDaysAgo(4) // 断 3 天，streakDays 30
    const e = makeupEligibilityOf(before, TODAY)
    const afterMakeup = {
      ...before,
      streakDays: e.newStreakDays as number,
      streakBest: e.newStreakBest as number,
      lastReadDate: e.newLastReadDate as string,
    }
    const afterRead = applyRead(afterMakeup, TODAY)
    expect(afterRead.streakDays).toBe(34)
    expect(afterRead.counted).toBe(true)
  })

  it('不补直接读今天 ⇒ 归 1（这就是补签要救的东西）', () => {
    expect(applyRead(readDaysAgo(4), TODAY).streakDays).toBe(1)
  })

  it('streakBest 不受断档影响；补完超过最长时同步刷新', () => {
    const before = readDaysAgo(4)
    expect(before.streakBest).toBe(47)
    const e = makeupEligibilityOf({ ...before, streakBest: 30 }, TODAY)
    expect(e.newStreakBest).toBe(33)
  })
})

describe('makeupGapDatesOf / makeupTotalCostOf', () => {
  it('缺口日期按升序返回（today 前 gapDays 天）', () => {
    expect(makeupGapDatesOf(TODAY, 2)).toEqual(['2026-10-04', '2026-10-05'])
    expect(makeupGapDatesOf(TODAY, 0)).toEqual([])
  })

  it('只算补签本身（饼干）', () => {
    expect(makeupTotalCostOf(1)).toBe(100)
    expect(makeupTotalCostOf(3)).toBe(300)
  })
})
