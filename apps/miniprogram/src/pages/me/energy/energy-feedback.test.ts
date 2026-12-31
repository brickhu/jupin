import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * ⭐ 能量页两条反馈口径（用户 2026-12-18）：
 *   ① 看广告补 `AD_ENERGY_REWARD` 成功后：toast 报同一个百分比；顶部能量数字 + 圆环做增长动画。
 *   ② 吃饼干补满前：先 wx.showModal 确认 —— 文案带「扣除 N 块饼干 / 补足到 100% / 剩余 N 块」，
 *      【取消】什么都不做，【确认】才开始兑换（requestId 在确认之后才领）。
 */
const DIR = fileURLToPath(new URL('./', import.meta.url))
const TS = readFileSync(DIR + 'energy.ts', 'utf-8')
const AD = readFileSync(DIR + '../lib/ad-energy.ts', 'utf-8')

describe('能量页 · 看广告补能量反馈', () => {
  it('成功 toast 报共享常量百分比（数字来自 AD_ENERGY_REWARD）', () => {
    expect(AD).toContain(
      "return COPY.messages.pages.meLibAdEnergy.adRewardToast + AD_ENERGY_REWARD + '%'",
    )
    expect(TS).toContain('const toast = adRewardToast(res)')
  })

  it('load() 里能量变多（非首次 / 非无限）→ 顶部数字与圆环做补间动画', () => {
    expect(TS).toContain('const animate = !this.data.loading && !display.infinite && !this.data.infinite && energy.energy > prevEnergy')
    expect(TS).toContain('if (animate) this.animateEnergyUp(prevEnergy, energy.energy)')
    // 动画期间不要把显示字段直接写成终值（避免先跳后动）
    expect(TS).toContain('energyText: animate ? this.data.energyText : balanceText')
    expect(TS).toContain('energyRing: animate ? this.data.energyRing : ringDataUri(')
  })

  it('animateEnergyUp：easeOutCubic 逐帧改 energyText 和 energyRing；可停；离开页面会停', () => {
    expect(TS).toContain('animateEnergyUp(fromPct: number, toPct: number)')
    expect(TS).toContain('const eased = 1 - Math.pow(1 - k, 3)')
    expect(TS).toContain("this.setData({ energyText: Math.round(v) + '%', energyRing: ringDataUri(v, ENERGY_RING_COLOR) })")
    expect(TS).toContain('this.energyAnimTimer = setInterval(tick, ENERGY_ANIM_STEP_MS)')
    expect(TS).toContain('stopEnergyAnim()')
    expect(TS).toContain('this.stopEnergyAnim()')
    // data.energy 立刻是服务端权威值，动画只改显示字段
    expect(TS).toContain('energy: energy.energy,')
  })
})

describe('能量页 · 吃饼干前确认框（wx.showModal）', () => {
  const at = TS.indexOf('async onExchange()')
  const body = TS.slice(at, TS.indexOf('/* ------', at))

  it('弹确认框：标题 / 内容（扣 N 块、补足到 floor%、剩 M 块）/ 取消 + 确认', () => {
    expect(body).toContain('wx.showModal({')
    expect(body).toContain(
      'title: COPY.messages.pages.meEnergy.onExchange + cost + COPY.messages.pages.meEnergy.onExchange2',
    )
    expect(body).toContain(
      'content: COPY.messages.pages.meEnergy.onExchange3 + cost + COPY.messages.pages.meEnergy.onExchange4 + floor + COPY.messages.pages.meEnergy.onExchange5 + left + COPY.messages.common.pieceUnit',
    )
    expect(body).toContain('cancelText: COPY.messages.common.cancel')
    expect(body).toContain('confirmText: COPY.messages.pages.meEnergy.onExchangeConfirmText')
    // 数从 data 现取：cost / floor / balance（剩余 = 余额 − cost）
    expect(body).toContain('const cost = Number(this.data.cookieCost) || 0')
    expect(body).toContain('const floor = Number(this.data.dailyFloor) || 100')
    expect(body).toContain('const balance = Number(this.data.cookieBalance) || 0')
    expect(body).toContain('const left = Math.max(0, balance - cost)')
  })

  it('兑换成功 toast「能量补充到100%」；随后的 load() 让数字 + 圆环补间', () => {
    // toast 里的百分比用 dailyFloor（100），不写死
    const toastAt = body.indexOf(
      "wx.showToast({ title: COPY.messages.pages.meEnergy.onExchange6 + floor + '%', icon: 'none' })",
    )
    expect(toastAt).toBeGreaterThan(-1)
    // 成功后 refreshMe() → load()（load 里对能量变多走 animateEnergyUp）
    const loadAt = body.indexOf('await this.load()', toastAt)
    expect(loadAt).toBeGreaterThan(toastAt)
    expect(TS).toContain('if (animate) this.animateEnergyUp(prevEnergy, energy.energy)')
  })

  it('只有确认才兑换：取消直接 return；兑换（exchanging / requestId）在确认之后', () => {
    const modal = body.indexOf('wx.showModal({')
    const cancelGate = body.indexOf('if (!confirmed) return')
    const exchanging = body.indexOf('this.setData({ exchanging: true })')
    const rid = body.indexOf("newRequestId('exchange')")
    const api = body.indexOf('exchangeCookies(requestId)')
    expect(modal).toBeGreaterThan(-1)
    expect(cancelGate).toBeGreaterThan(modal)
    expect(exchanging).toBeGreaterThan(cancelGate)
    expect(rid).toBeGreaterThan(exchanging)
    expect(api).toBeGreaterThan(rid)
    // 防连点：弹窗期间 exchangeAsking 挡住重复弹窗
    expect(body).toContain('this.data.exchanging || this.exchangeAsking')
    expect(body).toContain('this.exchangeAsking = true')
    expect(body).toContain('this.exchangeAsking = false')
  })
})

describe('Mac 支付入口提示', () => {
  it('购买无限能量包时提示用户改在自己的手机端下单，且提示前不请求订单', () => {
    const at = TS.indexOf('async onBuy(')
    const body = TS.slice(at, TS.indexOf('showInfiniteFlash(', at))
    const platformGate = body.indexOf('const paymentError = virtualPaymentPlatformError')
    const modal = body.indexOf('wx.showModal({', platformGate)
    const order = body.indexOf('const order = await createShopOrder(code)')
    expect(platformGate).toBeGreaterThan(-1)
    expect(modal).toBeGreaterThan(platformGate)
    expect(body).toContain('title: COPY.messages.common.payPhoneTitle')
    expect(body).toContain('content: COPY.messages.common.payMacHint')
    expect(order).toBeGreaterThan(modal)
    expect(body.indexOf('return', modal)).toBeLessThan(order)
  })
})
