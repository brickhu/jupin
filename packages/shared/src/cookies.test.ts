import { describe, expect, it } from 'vitest'
import {
  COOKIES_PER_ENERGY,
  COOKIE_RANK_MIN_SAMPLE,
  STREAK_MILESTONE_COOKIES,
  STREAK_MILESTONE_DAYS,
  cookieAwardOf,
  cookieBaseOf,
  cookieRankFactor,
  cookiesForEnergyRefill,
  resultFormOf,
  streakMilestoneOf,
} from './cookies'

describe('cookieBaseOf —— 难度基准', () => {
  it('A1 10 / A2 20 / B1 30 / B2 40 / C1 50 / C2 60', () => {
    expect((['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const).map((l) => cookieBaseOf(l))).toEqual([10, 20, 30, 40, 50, 60])
  })

  it('⚠️ 难度未知（老内容 / null）按 A1 兜底 —— 不报错，也不给 0', () => {
    expect(cookieBaseOf(null)).toBe(10)
    expect(cookieBaseOf(undefined)).toBe(10)
  })
})

describe('补能量 —— 0.5 块饼干 / 1%（用户 2026-12-27 定）', () => {
  it('单价是 0.5，不是旧的 10', () => {
    expect(COOKIES_PER_ENERGY).toBe(0.5)
  })

  it('缺 100% = 50 块；缺 20% = 10 块；缺 10% = 5 块', () => {
    expect(cookiesForEnergyRefill(100)).toBe(50)
    expect(cookiesForEnergyRefill(20)).toBe(10)
    expect(cookiesForEnergyRefill(10)).toBe(5)
  })

  it('饼干余额是整数块：缺的百分点为奇数时向上取整（缺 1% = 1 块、缺 3% = 2 块）', () => {
    expect(cookiesForEnergyRefill(1)).toBe(1)
    expect(cookiesForEnergyRefill(3)).toBe(2)
    expect(cookiesForEnergyRefill(21)).toBe(11)
  })

  it('0 / 负数 / 非数字一律 0 块（不会算出负费用）', () => {
    for (const v of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(cookiesForEnergyRefill(v)).toBe(0)
    }
  })
})

describe('streakMilestoneOf —— 连战每满 7 天一轮饼干（prd §7.6）', () => {
  it('⭐ 第 7 / 14 / 21 天命中，各发一轮；金额暂定 200（待测算）', () => {
    expect(STREAK_MILESTONE_DAYS).toBe(7)
    expect(STREAK_MILESTONE_COOKIES).toBe(200)
    for (const days of [7, 14, 21, 70]) {
      expect(streakMilestoneOf({ streakDays: days, counted: true })).toEqual({
        reached: true,
        milestoneDays: days,
        reward: STREAK_MILESTONE_COOKIES,
      })
    }
  })

  it('非 7 的倍数不发：1 / 6 / 8 / 13 天都是 0', () => {
    for (const days of [0, 1, 6, 8, 13, 20]) {
      expect(streakMilestoneOf({ streakDays: days, counted: true })).toEqual({
        reached: false,
        milestoneDays: 0,
        reward: 0,
      })
    }
  })

  it('⭐ 同一天第二把没被计入（counted=false）不发——即使 streakDays 正好是 7', () => {
    expect(streakMilestoneOf({ streakDays: 7, counted: false })).toEqual({
      reached: false,
      milestoneDays: 0,
      reward: 0,
    })
  })

  it('脏数据不产生奖励', () => {
    expect(streakMilestoneOf({ streakDays: -7, counted: true }).reward).toBe(0)
    expect(streakMilestoneOf({ streakDays: Number.NaN, counted: true }).reward).toBe(0)
  })
})

describe('cookieRankFactor —— 名次分位 → 系数', () => {
  it('样本不足 10 人 ⇒ 一律满额（早鸟优势，刻意如此）', () => {
    for (const n of [0, 1, 5, 9]) expect(cookieRankFactor(0.95, n)).toBe(1)
  })

  it('样本够了才按分位走：前 10% ⇒ 100%、最后 10% ⇒ 10%', () => {
    expect(cookieRankFactor(0, 10)).toBe(1)
    expect(cookieRankFactor(0.05, 10)).toBe(1)
    expect(cookieRankFactor(0.95, 10)).toBe(0.1)
  })

  it('逐档递减：0.15 ⇒ 90%、0.55 ⇒ 50%', () => {
    expect(cookieRankFactor(0.15, 100)).toBe(0.9)
    expect(cookieRankFactor(0.55, 100)).toBe(0.5)
  })

  it('⚠️ 浮点不冒出来（0.7 不是 0.7000000000000001）', () => {
    expect(cookieRankFactor(0.35, 100)).toBe(0.7)
  })

  it('⚠️ 样本够但分位拿不到 ⇒ **也给满额**（宁可多发，不凭空扣）', () => {
    expect(cookieRankFactor(null, 100)).toBe(1)
    expect(cookieRankFactor(Number.NaN, 100)).toBe(1)
  })

  it('越界的分位被夹住，不抛', () => {
    expect(cookieRankFactor(-1, 100)).toBe(1)
    expect(cookieRankFactor(2, 100)).toBe(0.1)
  })

  it('刚好第 10 人开始按分位（边界：9 与 10）', () => {
    expect(cookieRankFactor(0.95, COOKIE_RANK_MIN_SAMPLE - 1)).toBe(1)
    expect(cookieRankFactor(0.95, COOKIE_RANK_MIN_SAMPLE)).toBe(0.1)
  })
})

describe('cookieAwardOf —— 得分 × 难度系数 × 单词数', () => {
  const base = { difficulty: 'B1' as const, wordCount: 5, percentile: 0, sampleSize: 0 }

  it('新句：round(得分 × 难度系数 × 单词数)', () => {
    expect(cookieAwardOf({ ...base, score: 80, bestInSentence: null }).earned).toBe(28) // B1 0.07 × 5
    expect(cookieAwardOf({ ...base, difficulty: 'A1', score: 90, bestInSentence: null }).earned).toBe(23) // A1 0.05 → 22.5
    expect(cookieAwardOf({ ...base, difficulty: 'C2', score: 80, bestInSentence: null }).earned).toBe(40) // C2 0.10
    expect(cookieAwardOf({ ...base, difficulty: 'A2', score: 33, bestInSentence: null }).earned).toBe(10) // A2 0.06 → 9.9
  })

  it('⭐ 单词数是**乘数**：同样 80 分，10 词是 5 词句的 2 倍', () => {
    const short = cookieAwardOf({ ...base, score: 80, wordCount: 5, bestInSentence: null }).earned
    const long = cookieAwardOf({ ...base, score: 80, wordCount: 10, bestInSentence: null }).earned
    expect(short).toBe(28)
    expect(long).toBe(56)
  })

  it('⚠️ 单词数取不到（0 / 空正文）= 不发 —— 算不出金额的宁可不发', () => {
    expect(cookieAwardOf({ ...base, score: 80, wordCount: 0, bestInSentence: null }).earned).toBe(0)
    expect(cookieAwardOf({ ...base, score: 80, wordCount: Number.NaN, bestInSentence: null }).earned).toBe(0)
  })

  it('重读：没超过前高 = 0；超过了 = round(本次得分 × 系数 × 单词数)', () => {
    expect(cookieAwardOf({ ...base, score: 88, bestInSentence: 80 }).earned).toBe(31) // 88 × 0.07 × 5
    expect(cookieAwardOf({ ...base, score: 80, bestInSentence: 80 }).earned).toBe(0)
    expect(cookieAwardOf({ ...base, score: 75, bestInSentence: 80 }).earned).toBe(0)
  })

  it('难度未知（老内容 / null）按 A1 0.05', () => {
    expect(cookieAwardOf({ ...base, difficulty: null, score: 80, bestInSentence: null }).earned).toBe(20)
  })

  it('⚠️ 脏数据不抛：分数/前高非数字都当 0', () => {
    expect(cookieAwardOf({ ...base, score: Number.NaN, bestInSentence: null }).earned).toBe(0)
    expect(cookieAwardOf({ ...base, score: 90, bestInSentence: Number.NaN }).earned).toBeGreaterThan(0)
  })

  it('rankFactor 恒 1、base = 系数 × 100、wordCount 原样回填（明细可解释）', () => {
    const a = cookieAwardOf({ ...base, difficulty: 'B2', score: 90, wordCount: 30, bestInSentence: null })
    expect(a.rankFactor).toBe(1)
    expect(a.base).toBe(8)
    expect(a.wordCount).toBe(30)
  })
})

describe('resultFormOf —— 只看前高（没有「85 分攻克线」）', () => {
  it('⭐ 首次读 · 拿到饼干 ⇒ 本句开分 +N', () => {
    const r = resultFormOf({ score: 99.2, earned: 8, previousBest: null })
    expect(r.form).toBe('first')
    expect(r.text).toBe('本句开分，+8 🍪')
  })

  it('首次读 · 没拿到 ⇒ 鼓励再读一遍，不提任何分数线', () => {
    const r = resultFormOf({ score: 34.8, earned: 0, previousBest: null })
    expect(r.form).toBe('first')
    expect(r.text).not.toContain('攻克')
    expect(r.text).not.toContain('85')
  })

  it('⭐ 超过前高 ⇒ 超越前高 +N', () => {
    const r = resultFormOf({ score: 94.7, earned: 9, previousBest: 90 })
    expect(r.form).toBe('beat-record')
    expect(r.text).toBe('超越前高，+9 🍪')
  })

  it('差 N 分突破前高（跨过前高要 0.1，向上取整）', () => {
    // 82.6 + 0.1 - 68.1 = 14.6 ⇒ 15
    expect(resultFormOf({ score: 68.1, earned: 0, previousBest: 82.6 }).text).toBe('差15分突破前高')
    // 正好追平前高 ⇒ 还要 1 分
    expect(resultFormOf({ score: 92, earned: 0, previousBest: 92 }).text).toBe('差1分突破前高')
  })

  it('⚠️ 屏幕文案里不出现「+0」、也不出现「攻克」/「85」', () => {
    const cases = [
      { score: 40, earned: 0, previousBest: null },
      { score: 91, earned: 0, previousBest: 92 },
      { score: 60, earned: 0, previousBest: 70 },
    ]
    for (const c of cases) {
      const t = resultFormOf(c).text
      expect(t).not.toContain('+0')
      expect(t).not.toContain('攻克')
      expect(t).not.toContain('85')
    }
  })
})
