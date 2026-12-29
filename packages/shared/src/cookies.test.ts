import { describe, expect, it } from 'vitest'
import {
  COOKIES_PER_ENERGY,
  COOKIE_BEST_SCORE_FACTOR,
  cookieAwardOf,
  cookieRechargePriceFen,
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

describe('cookieAwardOf —— 跟读上榜奖励（用户 2026-12-30 定）', () => {
  it('难度 C2（系数 1）时基础 = round(本次句子得分 × 0.1)，0–10；≥5 分开始有 1 块', () => {
    expect(COOKIE_BEST_SCORE_FACTOR).toBe(0.1)
    expect(cookieAwardOf({ score: 100, bestInSentence: null, difficulty: 'C2' }).base).toBe(10)
    expect(cookieAwardOf({ score: 50, bestInSentence: null, difficulty: 'C2' }).base).toBe(5)
    expect(cookieAwardOf({ score: 5, bestInSentence: null, difficulty: 'C2' }).base).toBe(1) // round(0.5) = 1
    expect(cookieAwardOf({ score: 4.9, bestInSentence: null, difficulty: 'C2' }).base).toBe(0)
    expect(cookieAwardOf({ score: 0, bestInSentence: null, difficulty: 'C2' }).base).toBe(0)
  })

  it('新句首次与严格破前高才发；追平 / 退步不发（isBest 同步）', () => {
    expect(cookieAwardOf({ score: 88, bestInSentence: null, difficulty: 'C2' })).toEqual({ earned: 9, base: 9, isBest: true })
    expect(cookieAwardOf({ score: 88, bestInSentence: 80, difficulty: 'C2' })).toEqual({ earned: 9, base: 9, isBest: true })
    expect(cookieAwardOf({ score: 80, bestInSentence: 80, difficulty: 'C2' })).toEqual({ earned: 0, base: 8, isBest: false })
    expect(cookieAwardOf({ score: 75, bestInSentence: 80, difficulty: 'C2' })).toEqual({ earned: 0, base: 8, isBest: false })
  })

  it('最佳战绩但基础取整为 0（<5 分）：earned = 0，base 仍留 0；40 分最佳战绩 = 4 块', () => {
    expect(cookieAwardOf({ score: 4, bestInSentence: 3, difficulty: 'C2' })).toEqual({ earned: 0, base: 0, isBest: true })
    expect(cookieAwardOf({ score: 4, bestInSentence: null, difficulty: 'C2' })).toEqual({ earned: 0, base: 0, isBest: true })
    expect(cookieAwardOf({ score: 40, bestInSentence: 30, difficulty: 'C2' })).toEqual({ earned: 4, base: 4, isBest: true })
  })

  it('难度系数统一进入金额：A1..C2 与缺失 A1 兜底', () => {
    expect(
      (['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const).map(
        (difficulty) => cookieAwardOf({ score: 80, bestInSentence: null, difficulty }).base,
      ),
    ).toEqual([4, 5, 6, 6, 8, 8])
    expect(cookieAwardOf({ score: 80, bestInSentence: null }).base).toBe(4)
    expect(cookieAwardOf({ score: 80, bestInSentence: null, difficulty: null }).base).toBe(4)
    expect(cookieAwardOf({ score: 80, bestInSentence: null, difficulty: 'Z9' as never }).base).toBe(4)
  })

  it('连战 / 封顶字段不参与：金额只由本次得分、难度系数与是否最佳战绩决定', () => {
    const a = cookieAwardOf({ score: 80, bestInSentence: null, difficulty: 'C2' })
    expect(Object.keys(a).sort()).toEqual(['base', 'earned', 'isBest'])
    expect(cookieAwardOf({ score: 80, bestInSentence: null, difficulty: 'C2' })).toEqual(a)
    // 越界分数夹在 100：基础最大 10（旧口径的封顶 20 已取消，基础本身最大 10）
    expect(cookieAwardOf({ score: 999, bestInSentence: null, difficulty: 'C2' })).toEqual({ earned: 10, base: 10, isBest: true })
  })

  it('脏数据不抛：分数非数字当 0；前高非数字当 0（仍算一次重读）', () => {
    expect(cookieAwardOf({ score: Number.NaN, bestInSentence: null, difficulty: 'C2' })).toEqual({
      earned: 0,
      base: 0,
      isBest: true,
    })
    expect(cookieAwardOf({ score: 90, bestInSentence: Number.NaN, difficulty: 'C2' })).toMatchObject({
      earned: 9,
      base: 9,
      isBest: true,
    })
  })
})

describe('resultFormOf —— 只看前高（没有「85 分攻克线」）', () => {
  it('⭐ 首次读 · 拿到饼干 ⇒ 本句开分 +N', () => {
    const r = resultFormOf({ score: 99.2, earned: 1, previousBest: null })
    expect(r.form).toBe('first')
    expect(r.text).toBe('本句开分，+1 🍪')
  })

  it('首次读 · 没拿到 ⇒ 鼓励再读一遍，不提任何分数线', () => {
    const r = resultFormOf({ score: 34.8, earned: 0, previousBest: null })
    expect(r.form).toBe('first')
    expect(r.text).not.toContain('攻克')
    expect(r.text).not.toContain('85')
  })

  it('⭐ 超过前高 ⇒ 超越前高 +N；最佳战绩但无饼干时不出现 +0', () => {
    const r = resultFormOf({ score: 94.7, earned: 1, previousBest: 90 })
    expect(r.form).toBe('beat-record')
    expect(r.text).toBe('超越前高，+1 🍪')
    const noCookie = resultFormOf({ score: 40, earned: 0, previousBest: 30 })
    expect(noCookie).toEqual({ form: 'beat-record', text: '超越前高' })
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
      { score: 45, earned: 0, previousBest: 40 },
    ]
    for (const c of cases) {
      const t = resultFormOf(c).text
      expect(t).not.toContain('+0')
      expect(t).not.toContain('攻克')
      expect(t).not.toContain('85')
    }
  })
})
