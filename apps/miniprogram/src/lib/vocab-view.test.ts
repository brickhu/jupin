import { describe, expect, it } from 'vitest'

import {
  dueTextOf,
  emptyDueText,
  intervalTextOf,
  progressTextOf,
  reviewButtonText,
  rewardLineOf,
  summaryLineOf,
} from './vocab-view'

/** 北京时间 2026-12-14 10:00 */
const NOW = Date.UTC(2026, 11, 14, 2, 0, 0)

describe('dueTextOf —— 列表右侧那行', () => {
  it('已到期 / 今天晚些时候 → 今天复习', () => {
    expect(dueTextOf(NOW - 1, NOW)).toBe('今天复习')
    expect(dueTextOf(NOW + 2 * 3_600_000, NOW)).toBe('今天复习')
  })

  it('明天 → 明天（按自然日，不是"距今 24 小时"）', () => {
    const tomorrowMorning = Date.UTC(2026, 11, 15, 1, 0, 0) // 北京时间 09:00
    expect(dueTextOf(tomorrowMorning, NOW)).toBe('明天')
  })

  it('更远 → N 天后', () => {
    expect(dueTextOf(Date.UTC(2026, 11, 17, 1, 0, 0), NOW)).toBe('3 天后')
  })

  it('非法时间 → 空串（不画一个假日期）', () => {
    expect(dueTextOf(Number.NaN, NOW)).toBe('')
  })
})

describe('intervalTextOf / progressTextOf', () => {
  it('间隔至少 1 天', () => {
    expect(intervalTextOf(1)).toBe('1 天后')
    expect(intervalTextOf(16)).toBe('16 天后')
    expect(intervalTextOf(0)).toBe('1 天后')
  })

  it('进度不越界', () => {
    expect(progressTextOf(0, 12)).toBe('1 / 12')
    expect(progressTextOf(11, 12)).toBe('12 / 12')
    expect(progressTextOf(4, 0)).toBe('0 / 0')
  })
})

describe('生词本页的文案', () => {
  it('奖励行：有上限就报上限', () => {
    expect(rewardLineOf(6, 20, 2)).toBe('今天已得 6 🍪（上限 40）')
    expect(rewardLineOf(6, 0, 2)).toBe('今天已得 6 🍪')
  })

  it('按钮：到期优先，其次随便复习，最后空态', () => {
    expect(reviewButtonText(25, 60)).toBe('一键复习 20 个词')
    expect(reviewButtonText(3, 60)).toBe('一键复习 3 个词')
    expect(reviewButtonText(0, 60)).toBe('随便复习 10 个词')
    expect(reviewButtonText(0, 0)).toBe('还没有生词')
  })

  it('总结行：没拿到饼干就不画 +0', () => {
    expect(summaryLineOf(12, 9, 18)).toBe('12 个词 · 答对 9 个 · +18 🍪')
    expect(summaryLineOf(10, 10, 0)).toBe('10 个词 · 答对 10 个')
  })

  it('0 到期时的说明分两种（有词 vs 空生词本）', () => {
    expect(emptyDueText(5)).toContain('随便复习')
    expect(emptyDueText(0)).toContain('长按')
  })
})
