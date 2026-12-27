import { describe, expect, it } from 'vitest'

import {
  COOKIE_PACKS,
  COOKIE_RECHARGE,
  GOODS_KIND,
  INFINITE_ENERGY_PACKS,
  PAY_MIN_PRICE_FEN,
} from './constants'

/**
 * 商品档位的**不变量** —— 这些错在界面上都看不出来，只有到支付那一步才炸。
 *
 * ⚠️ 档位已从「买 N% 能量」换成「单日 / 单月 / 全年无限能量包」（2026-12，prd §7.7）：
 *    所以这里不再有"点数 × 百分比"的约束，改成"天数 × 整元价格"。
 */
describe('无限能量包档位', () => {
  it('商品码唯一', () => {
    const codes = INFINITE_ENERGY_PACKS.map((g) => g.code)
    expect(new Set(codes).size).toBe(codes.length)
  })

  it('都是无限能量包、天数为正、价格为正', () => {
    for (const g of INFINITE_ENERGY_PACKS) {
      expect(g.kind, g.code).toBe(GOODS_KIND.infiniteEnergy)
      expect(Number.isInteger(g.amount), g.code).toBe(true)
      expect(g.amount, g.code).toBeGreaterThan(0)
      expect(g.priceFen, g.code).toBeGreaterThan(0)
    }
  })

  it('三档就是 1 / 30 / 365 天', () => {
    expect(INFINITE_ENERGY_PACKS.map((g) => g.amount).sort((a, b) => a - b)).toEqual([1, 30, 365])
  })

  /**
   * ⚠️⚠️ 这条是**iOS 的硬约束**，不是审美：
   *    Apple 支付最低 1 元，而道具价格安卓/iOS 双端通用 —— 定低了 iOS 端直接支付失败。
   */
  it('每档价格都不低于 iOS 的最低支付金额（1 元）', () => {
    for (const g of INFINITE_ENERGY_PACKS) {
      expect(g.priceFen, g.code + ' 低于 iOS 最低支付金额，iOS 用户会支付失败').toBeGreaterThanOrEqual(
        PAY_MIN_PRICE_FEN,
      )
    }
  })

  /**
   * ⚠️⚠️ 价格必须是**整元** —— 这不是审美，是微信侧的硬约束：
   *    「道具管理」的批量导入模板明写「道具价格：需为整数，不超过 10000 元」，
   *    而道具价格是安卓 / iOS 双端通用的**唯一**价格。
   *    我们这边写 ¥19.90、微信侧只能填 20 ⇒ 发货时对账报 -15013。
   */
  it('每档价格都是整元（微信侧道具只能填整数元）', () => {
    for (const g of INFINITE_ENERGY_PACKS) {
      expect(g.priceFen % 100, g.code + ' 不是整元，微信侧道具填不了').toBe(0)
    }
  })

  /**
   * ⭐ 阶梯定价的意义就在这一条：买得越久**每天越便宜**。
   *    排错了（比如全年比单月单价还贵）会让长期档位彻底没人买。
   */
  it('每天单价随档位单调下降', () => {
    const sorted = [...INFINITE_ENERGY_PACKS].sort((a, b) => a.amount - b.amount)
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]
      const cur = sorted[i]
      if (!prev || !cur) continue
      expect(
        cur.priceFen / cur.amount,
        cur.code + ' 的每天单价没有比上一档（' + prev.code + '）更低',
      ).toBeLessThan(prev.priceFen / prev.amount)
    }
  })

  /**
   * ⚠️ 商品码同时就是微信侧道具 ID（用户 2026-12 配置的那三个）——
   *    改码必须两边一起改，而且官方限制道具 ID 只能是字母/数字/下划线。
   */
  it('商品码与微信道具 ID 同名且格式合法', () => {
    for (const g of INFINITE_ENERGY_PACKS) {
      expect(g.code, g.code).toMatch(/^[A-Za-z0-9_-]{4,32}$/)
      expect(g.code.startsWith('infinite_energy_'), g.code).toBe(true)
    }
  })
})

describe('饼干充值计价锚点 —— 微信虚拟货币（1 元 = 100 饼干，数量可由用户选）', () => {
  it('只有一个计价锚点 100 个 = ¥1，kind 是 cookies（走代币充值，不是道具直购）', () => {
    expect(COOKIE_PACKS).toHaveLength(1)
    const g = COOKIE_PACKS[0]!
    expect(g.code).toBe('cookies_100')
    expect(g.kind).toBe(GOODS_KIND.cookies)
    expect(g.amount).toBe(100)
    expect(g.priceFen).toBe(100)
    // 这个行不再是唯一可买数量：amount 同时是最低充值量 / 步长
    expect(g.amount).toBe(COOKIE_RECHARGE.min)
    expect(g.amount).toBe(COOKIE_RECHARGE.step)
  })

  it('兑换比例就是 100 饼干 / 1 元（1 元 : 100；不能悄悄改一边）', () => {
    for (const g of COOKIE_PACKS) {
      expect(g.amount / (g.priceFen / 100)).toBe(100)
    }
  })

  it('不低于 iOS 最低支付金额、整元、且不与无限能量包撞商品码', () => {
    const all = [...COOKIE_PACKS, ...INFINITE_ENERGY_PACKS]
    expect(new Set(all.map((g) => g.code)).size).toBe(all.length)
    for (const g of COOKIE_PACKS) {
      expect(g.priceFen).toBeGreaterThanOrEqual(PAY_MIN_PRICE_FEN)
      expect(g.priceFen % 100).toBe(0)
    }
  })
})
