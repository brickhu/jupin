import { describe, expect, it } from 'vitest'

import { computeCookies } from './cookies'

/**
 * ⭐ 服务端只多做一件事：把「这次确认前的历史最好分 + 结算后的连战天数」
 *    接上 shared 的纯函数，并把依据写进 cookie_meta。
 *    金额算法本身在 packages/shared/src/cookies.test.ts 里逐条钉着。
 */
describe('computeCookies —— 快照 + 记账依据', () => {
  const base = { score: 90, difficulty: 'A2' as const, highestInSentence: null, streakDays: 1 }

  it('⭐ 新句：基础 = round(9 × 0.6) = 5；依据里留 基础 / 难度 / 连战 供复核', () => {
    const c = computeCookies(base)
    expect(c.earned).toBe(5)
    expect(c).toMatchObject({ base: 5, difficultyFactor: 0.6, streakDays: 1, streakBonus: 0 })
    expect(c.meta).toMatchObject({
      bestInSentence: null,
      difficulty: 'A2',
      difficultyFactor: 0.6,
      base: 5,
      streakDays: 1,
      streakBonus: 0,
      maxPerRead: 20,
    })
    // 旧口径的字段不再进入快照
    expect(c.meta).not.toHaveProperty('wordCount')
    expect(c.meta).not.toHaveProperty('rankFactor')
    expect(c.meta).not.toHaveProperty('percentile')
  })

  it('连战用「这次确认之后」的天数：5 天 ×1，7 天 ×1.2，30 天 ×1.5，360 天 ×2', () => {
    expect(computeCookies({ ...base, streakDays: 6 }).earned).toBe(5)
    expect(computeCookies({ ...base, streakDays: 7 }).earned).toBe(6)
    expect(computeCookies({ ...base, streakDays: 30 }).earned).toBe(8)
    expect(computeCookies({ ...base, streakDays: 360 }).earned).toBe(10)
    expect(computeCookies({ ...base, streakDays: 360 }).meta.streakBonus).toBe(1)
  })

  it('重读：没超前高 = 0；严格超过 = 按本次分数重算', () => {
    // A2 90：5.4 → 5；91：5.46 → 5；100：6
    expect(computeCookies({ ...base, score: 90, highestInSentence: 90 }).earned).toBe(0)
    expect(computeCookies({ ...base, score: 91, highestInSentence: 90 }).earned).toBe(5)
    expect(computeCookies({ ...base, score: 100, highestInSentence: 80 }).earned).toBe(6)
  })

  it('难度未知（老内容）按 A1 0.5 兜底：90 分基础 = round(9 × 0.5) = 5', () => {
    const c = computeCookies({ ...base, difficulty: null })
    expect(c.base).toBe(5)
    expect(c.difficultyFactor).toBe(0.5)
    expect(c.earned).toBe(5)
  })

  it('同一输入永远同一结果（纯函数：重放不会越算越多）', () => {
    const input = { score: 93, difficulty: 'B1' as const, highestInSentence: 88, streakDays: 14 }
    expect(computeCookies(input)).toEqual(computeCookies(input))
  })

  it('单次最多 20：输入越界也不会超过（封顶在纯函数里）', () => {
    expect(computeCookies({ ...base, score: 999, difficulty: 'C2', streakDays: 360 }).earned).toBe(20)
  })
})
