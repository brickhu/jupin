import { describe, expect, it } from 'vitest'

import { computeCookies } from './cookies'

/**
 * ⭐ 服务端只多做一件事：把「这次确认前的历史最好分」接上 shared 的纯函数，
 *    并把依据写进 cookie_meta。金额算法本身在 packages/shared/src/cookies.test.ts 逐条钉着。
 */
describe('computeCookies —— 快照 + 记账依据（用户 2026-12-30 定）', () => {
  const base = { score: 90, highestInSentence: null, difficulty: 'C2' as const }

  it('⭐ 新句：基础 = round(90 × 0.1 × 难度系数)，C2 得 9；依据留难度与系数', () => {
    const c = computeCookies(base)
    expect(c).toMatchObject({ earned: 9, base: 9, isBest: true })
    expect(c.meta).toMatchObject({
      bestInSentence: null,
      base: 9,
      isBest: true,
      difficulty: 'C2',
      factor: 1,
    })
    // 旧口径的连战 / 封顶字段不再进入快照
    expect(c.meta).not.toHaveProperty('streakDays')
    expect(c.meta).not.toHaveProperty('streakBonus')
    expect(c.meta).not.toHaveProperty('maxPerRead')
    expect(c.meta).not.toHaveProperty('wordCount')
  })

  it('⭐ 难度系数进入饼干：A1=0.55..C2=1，缺失/未知按 A1=0.55 兜底', () => {
    const cases = [
      ['A1', 5],
      ['A2', 5],
      ['B1', 7],
      ['B2', 7],
      ['C1', 9],
      ['C2', 9],
    ] as const
    for (const [difficulty, base] of cases) {
      const c = computeCookies({ score: 90, highestInSentence: null, difficulty })
      expect(c, difficulty).toMatchObject({ base, earned: base, isBest: true })
      expect(c.meta).toMatchObject({ difficulty, factor: expect.any(Number) })
    }
    expect(computeCookies({ score: 90, highestInSentence: null })).toMatchObject({
      base: 5,
      earned: 5,
    })
    expect(computeCookies({ score: 90, highestInSentence: null, difficulty: null }).meta).toMatchObject({
      difficulty: null,
      factor: 0.55,
    })
  })

  it('⭐ 重读：没超前高（含追平）= 0；严格超过 = 按本次分数重算', () => {
    expect(computeCookies({ score: 90, highestInSentence: 90, difficulty: 'C2' })).toMatchObject({ earned: 0, base: 9, isBest: false })
    expect(computeCookies({ score: 85, highestInSentence: 90, difficulty: 'C2' })).toMatchObject({ earned: 0, base: 9, isBest: false })
    expect(computeCookies({ score: 91, highestInSentence: 90, difficulty: 'C2' })).toMatchObject({ earned: 9, base: 9, isBest: true })
  })

  it('⭐ 5 分以下：最佳战绩也发 0（基础四舍五入是 0）；40 分最佳战绩 = 4 块', () => {
    expect(computeCookies({ score: 4.9, highestInSentence: null, difficulty: 'C2' })).toMatchObject({ earned: 0, base: 0, isBest: true })
    expect(computeCookies({ score: 40, highestInSentence: 30, difficulty: 'C2' })).toMatchObject({ earned: 4, base: 4, isBest: true })
  })

  it('同一输入永远同一结果（纯函数：重放不会越算越多）', () => {
    const input = { score: 93, highestInSentence: 88, difficulty: 'B1' as const }
    expect(computeCookies(input)).toEqual(computeCookies(input))
  })

  it('分数越界夹到 0–100：输入 999 也最多发 10 块（不再有封顶 20 的旧字段）', () => {
    expect(computeCookies({ score: 999, highestInSentence: null, difficulty: 'C2' })).toMatchObject({ earned: 10, base: 10, isBest: true })
    expect(computeCookies({ score: Number.NaN, highestInSentence: null, difficulty: 'C2' })).toMatchObject({ earned: 0, base: 0, isBest: true })
  })
})
