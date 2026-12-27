import { describe, expect, it } from 'vitest'
import {
  COOKIES_PER_ENERGY,
  COOKIE_DIFFICULTY_FACTORS,
  COOKIE_MAX_PER_READ,
  COOKIE_STREAK_BONUS_TIERS,
  cookieAwardOf,
  cookieDifficultyFactorOf,
  cookieRechargePriceFen,
  cookieStreakBonusOf,
  cookiesForEnergyRefill,
  isValidCookieRechargeQuantity,
  normalizeCookieRechargeQuantity,
  resultFormOf,
} from './cookies'
import { COOKIE_RECHARGE } from './constants'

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

describe('cookieDifficultyFactorOf —— 难度系数（用户 2026-12-27 定）', () => {
  it('A1 0.5 / A2 0.6 / B1 0.7 / B2 0.8 / C1 0.9 / C2 1.0', () => {
    expect(COOKIE_DIFFICULTY_FACTORS).toEqual([0.5, 0.6, 0.7, 0.8, 0.9, 1])
    expect((['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const).map((l) => cookieDifficultyFactorOf(l))).toEqual([
      0.5, 0.6, 0.7, 0.8, 0.9, 1,
    ])
  })

  it('难度未知（老内容 / null）按 A1 0.5 兜底 —— 不报错也不给 0', () => {
    expect(cookieDifficultyFactorOf(null)).toBe(0.5)
    expect(cookieDifficultyFactorOf(undefined)).toBe(0.5)
  })
})

describe('cookieRechargeQuantity —— 100 起、按 100 递增（用户 2026-12-27 定）', () => {
  it('常量：最小 100 / 步长 100 / 单次上限 10000', () => {
    expect(COOKIE_RECHARGE).toEqual({ min: 100, step: 100, max: 10_000 })
  })

  it('100 / 200 / 300 / 400 / 1000 / 10000 都合法', () => {
    for (const q of [100, 200, 300, 400, 1000, 10_000]) {
      expect(isValidCookieRechargeQuantity(q), String(q)).toBe(true)
    }
  })

  it('下限以下 / 不是 100 的整数倍 / 超过上限 / 非整数都不合法', () => {
    for (const q of [0, 50, 99, 101, 150, 450, 10_001, -100, 100.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(isValidCookieRechargeQuantity(q), String(q)).toBe(false)
    }
  })

  it('输入回填：空 / 太小 → 100；不是整百 → 向上取到下一个 100；太大 → 10000', () => {
    for (const [raw, want] of [
      [0, 100],
      [50, 100],
      [100, 100],
      [101, 200],
      [150, 200],
      [199, 200],
      [200, 200],
      [9999, 10_000],
      [20_000, 10_000],
      [Number.NaN, 100],
    ] as const) {
      expect(normalizeCookieRechargeQuantity(raw), String(raw)).toBe(want)
    }
  })

  it('金额：100 个 = ¥1，200 = ¥2，300 = ¥3，400 = ¥4 —— 由 goods 锚点（100 个 = 100 分）算', () => {
    for (const q of [100, 200, 300, 400]) {
      expect(cookieRechargePriceFen(q, 100, 100), String(q)).toBe(q)
    }
    expect(cookieRechargePriceFen(10_000, 100, 100)).toBe(10_000)
  })
})

describe('cookieStreakBonusOf —— 连战加成（用户 2026-12-27 定）', () => {
  it('满 7 天 +20%、满 30 天 +50%、满 360 天 +100%', () => {
    expect(COOKIE_STREAK_BONUS_TIERS.map((t) => t.days)).toEqual([7, 30, 360])
    for (const d of [0, 1, 6]) expect(cookieStreakBonusOf(d), String(d)).toBe(0)
    for (const d of [7, 13, 29]) expect(cookieStreakBonusOf(d), String(d)).toBe(0.2)
    for (const d of [30, 100, 359]) expect(cookieStreakBonusOf(d), String(d)).toBe(0.5)
    for (const d of [360, 1000]) expect(cookieStreakBonusOf(d), String(d)).toBe(1)
  })

  it('⭐ 按最高达到的档位取，不逐档累加：满 30 天是 +50%（不是 20+50），满 360 天是 +100%', () => {
    expect(cookieStreakBonusOf(30)).toBe(0.5)
    expect(cookieStreakBonusOf(360)).toBe(1)
  })

  it('0 / 负数 / 非数字不产生加成（不会算出负加成）', () => {
    for (const v of [0, -7, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(cookieStreakBonusOf(v)).toBe(0)
    }
  })
})

describe('cookieAwardOf —— 基础 × 连战，单次封顶 20', () => {
  const input = {
    difficulty: 'B1' as const,
    bestInSentence: null as number | null,
    streakDays: 1,
  }

  it('基础 = round(得分 ÷ 10 × 难度系数)：B1 80 分 = 6、A1 90 分 = 5、C2 80 分 = 8、A2 33 分 = 2', () => {
    expect(cookieAwardOf({ ...input, score: 80 }).earned).toBe(6) // round(8 × 0.7) = round(5.6)
    expect(cookieAwardOf({ ...input, difficulty: 'A1', score: 90 }).earned).toBe(5) // round(9 × 0.5) = 4.5
    expect(cookieAwardOf({ ...input, difficulty: 'C2', score: 80 }).earned).toBe(8) // round(8 × 1.0)
    expect(cookieAwardOf({ ...input, difficulty: 'A2', score: 33 }).earned).toBe(2) // round(3.3 × 0.6) = 1.98
  })

  it('⭐ 单词数不再参与：结果里没有 wordCount，金额只由 得分/难度/连战 决定', () => {
    const a = cookieAwardOf({ ...input, score: 80 })
    expect(a).not.toHaveProperty('wordCount')
    expect(Object.keys(a).sort()).toEqual(
      ['base', 'difficultyFactor', 'earned', 'streakBonus', 'streakDays'].sort(),
    )
    // 同一个输入永远同一个结果（纯函数）
    expect(cookieAwardOf({ ...input, score: 80 })).toEqual(a)
  })

  it('⭐ 连战加成（按这次确认后的天数）：A2 80 分基础 5 → 1 天 5 / 7 天 6 / 30 天 8 / 360 天 10', () => {
    const at = (streakDays: number) =>
      cookieAwardOf({ score: 80, difficulty: 'A2', bestInSentence: null, streakDays }).earned
    expect(at(1)).toBe(5)
    expect(at(7)).toBe(6) // round(5 × 1.2)
    expect(at(30)).toBe(8) // round(5 × 1.5) = 7.5 → 8
    expect(at(360)).toBe(10) // round(5 × 2)
  })

  it('⭐ 单次封顶 20：C2 100 分满连战 360 天 = 20；越界脏分数也不超过 20', () => {
    expect(COOKIE_MAX_PER_READ).toBe(20)
    expect(
      cookieAwardOf({ score: 100, difficulty: 'C2', bestInSentence: null, streakDays: 360 }).earned,
    ).toBe(20)
    expect(
      cookieAwardOf({ score: 999, difficulty: 'C2', bestInSentence: null, streakDays: 360 }).earned,
    ).toBe(20)
  })

  it('重读：没超前高 = 0；严格超过 = 按本次分数重算；追平不算', () => {
    expect(cookieAwardOf({ ...input, score: 88, bestInSentence: 80 }).earned).toBe(6) // round(8.8 × 0.7) = 6.16 → 6
    expect(cookieAwardOf({ ...input, score: 80, bestInSentence: 80 }).earned).toBe(0)
    expect(cookieAwardOf({ ...input, score: 75, bestInSentence: 80 }).earned).toBe(0)
  })

  it('重读没超前高时，即使连战加成很高也不发（加成只作用于“该发”的成绩）', () => {
    expect(
      cookieAwardOf({ score: 80, difficulty: 'B1', bestInSentence: 90, streakDays: 360 }).earned,
    ).toBe(0)
  })

  it('难度未知（老内容 / null）按 A1 0.5：90 分 = 5', () => {
    expect(cookieAwardOf({ ...input, difficulty: null, score: 90 }).earned).toBe(5)
    expect(cookieAwardOf({ ...input, difficulty: undefined, score: 90 }).earned).toBe(5)
  })

  it('⚠️ 脏数据不抛：分数非数字当 0；前高非数字当 0（仍算一次重读）', () => {
    expect(cookieAwardOf({ ...input, score: Number.NaN }).earned).toBe(0)
    expect(cookieAwardOf({ ...input, score: 90, bestInSentence: Number.NaN }).earned).toBeGreaterThan(0)
  })

  it('快照字段可解释：base / difficultyFactor / streakDays / streakBonus', () => {
    const a = cookieAwardOf({ score: 80, difficulty: 'B2', bestInSentence: null, streakDays: 30 })
    expect(a).toMatchObject({
      base: 6, // round(8 × 0.8) = 6.4 → 6
      difficultyFactor: 0.8,
      streakDays: 30,
      streakBonus: 0.5,
      earned: 9, // round(6 × 1.5)
    })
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
