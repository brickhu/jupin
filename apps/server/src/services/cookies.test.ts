import { describe, expect, it } from 'vitest'

import { computeCookies } from './cookies'

/**
 * ⭐ 服务端只多做一件事：把「这次确认前的历史最好分」接上 shared 的纯函数，
 *    并把依据写进 cookie_meta。金额算法本身在 packages/shared/src/cookies.test.ts 逐条钉着。
 */
describe('computeCookies —— 快照 + 记账依据（用户 2026-12-29 定）', () => {
  const base = { score: 90, highestInSentence: null }

  it('⭐ 新句：基础 = round(90 × 0.1) = 9，最佳战绩 → earned 9；依据留前高 / 基础 / isBest', () => {
    const c = computeCookies(base)
    expect(c).toMatchObject({ earned: 9, base: 9, isBest: true })
    expect(c.meta).toMatchObject({ bestInSentence: null, base: 9, isBest: true })
    // 旧口径的字段不再进入快照
    expect(c.meta).not.toHaveProperty('difficulty')
    expect(c.meta).not.toHaveProperty('difficultyFactor')
    expect(c.meta).not.toHaveProperty('streakDays')
    expect(c.meta).not.toHaveProperty('streakBonus')
    expect(c.meta).not.toHaveProperty('maxPerRead')
    expect(c.meta).not.toHaveProperty('wordCount')
  })

  it('⭐ 重读：没超前高（含追平）= 0；严格超过 = 按本次分数重算', () => {
    expect(computeCookies({ score: 90, highestInSentence: 90 })).toMatchObject({ earned: 0, base: 9, isBest: false })
    expect(computeCookies({ score: 85, highestInSentence: 90 })).toMatchObject({ earned: 0, base: 9, isBest: false })
    expect(computeCookies({ score: 91, highestInSentence: 90 })).toMatchObject({ earned: 9, base: 9, isBest: true })
  })

  it('⭐ 5 分以下：最佳战绩也发 0（基础四舍五入是 0）；40 分最佳战绩 = 4 块', () => {
    expect(computeCookies({ score: 4.9, highestInSentence: null })).toMatchObject({ earned: 0, base: 0, isBest: true })
    expect(computeCookies({ score: 40, highestInSentence: 30 })).toMatchObject({ earned: 4, base: 4, isBest: true })
  })

  it('同一输入永远同一结果（纯函数：重放不会越算越多）', () => {
    const input = { score: 93, highestInSentence: 88 }
    expect(computeCookies(input)).toEqual(computeCookies(input))
  })

  it('分数越界夹到 0–100：输入 999 也最多发 10 块（不再有封顶 20 的旧字段）', () => {
    expect(computeCookies({ score: 999, highestInSentence: null })).toMatchObject({ earned: 10, base: 10, isBest: true })
    expect(computeCookies({ score: Number.NaN, highestInSentence: null })).toMatchObject({ earned: 0, base: 0, isBest: true })
  })
})
