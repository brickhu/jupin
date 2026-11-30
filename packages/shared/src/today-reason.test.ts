import { describe, expect, it } from 'vitest'

import { LEVEL_LABEL } from './level'
import { todayReasonOf, type TodayReasonWhy } from './today-reason'
import type { ArticleLevel } from './types/content'

/**
 * ⭐⭐ 今日挑战卡上那行理由（prd §7.1）—— **只允许四种文案、≤20 字**。
 * 这些断言是产品口径：改文案必须同时改 prd。
 */
describe('今日推荐的理由文案', () => {
  it('新用户：「先从 A1 开始」', () => {
    expect(todayReasonOf({ why: 'new', level: 0, myLevel: 0 })).toBe('先从 A1 开始')
  })

  it('同档：「这是你熟悉的{难度}」', () => {
    expect(todayReasonOf({ why: 'same-level', level: 2, myLevel: 2 })).toBe('这是你熟悉的B1')
    expect(todayReasonOf({ why: 'same-level', level: 5, myLevel: 5 })).toBe('这是你熟悉的C2')
  })

  it('未读优先：「这句你还没读过」', () => {
    expect(todayReasonOf({ why: 'unread', level: 2, myLevel: 2 })).toBe('这句你还没读过')
  })

  it('兜底换档：说清目标档与实际档', () => {
    expect(todayReasonOf({ why: 'fallback', level: 0, myLevel: 1 })).toBe(
      'A2今天没句子，先读这句A1',
    )
    expect(todayReasonOf({ why: 'fallback', level: 2, myLevel: 4 })).toBe(
      'C1今天没句子，先读这句B1',
    )
  })

  it('⚠️ fallback 却同档（数据不一致）⇒ 退回同档文案，不说自相矛盾的话', () => {
    expect(todayReasonOf({ why: 'fallback', level: 1, myLevel: 1 })).toBe('这是你熟悉的A2')
  })

  it('⭐⭐ 四种文案、四档组合都 ≤20 字（prd 硬约束）', () => {
    const whys: TodayReasonWhy[] = ['new', 'same-level', 'unread', 'fallback']
    const levels: ArticleLevel[] = [0, 1, 2, 3, 4, 5]
    for (const why of whys) {
      for (const level of levels) {
        for (const myLevel of levels) {
          const text = todayReasonOf({ why, level, myLevel })
          expect(text.length, `${why}/${level}/${myLevel}：${text}`).toBeLessThanOrEqual(20)
          expect(text.length, `${why}/${level}/${myLevel}：空文案`).toBeGreaterThan(0)
        }
      }
    }
  })

  it('⚠️ 只用档位标签，不把内部规则原文漏出去', () => {
    const text = todayReasonOf({ why: 'fallback', level: 0, myLevel: 2 })
    expect(text).toContain(LEVEL_LABEL[2])
    expect(text).toContain(LEVEL_LABEL[0])
  })
})
