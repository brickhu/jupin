import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { COPY } from '../copy/zh-CN'
import { resolveEnvFor, virtualPaymentPlatformError } from './env-routing'

describe('小程序运行环境分流', () => {
  it('模拟器始终走 local（即使版本形态是体验版/正式版）', () => {
    expect(resolveEnvFor('devtools', 'develop')).toBe('local')
    expect(resolveEnvFor('devtools', 'trial')).toBe('local')
    expect(resolveEnvFor('devtools', 'release')).toBe('local')
  })

  it('真机开发版走 dev，体验版和正式版都走 prod', () => {
    expect(resolveEnvFor('ios', 'develop')).toBe('dev')
    expect(resolveEnvFor('android', 'develop')).toBe('dev')
    expect(resolveEnvFor('ios', 'trial')).toBe('prod')
    expect(resolveEnvFor('android', 'trial')).toBe('prod')
    expect(resolveEnvFor('ios', 'release')).toBe('prod')
    expect(resolveEnvFor('android', 'release')).toBe('prod')
  })

  it('config.ts 的 resolveEnv 使用同一纯函数，不保留第二份分流规则', () => {
    const src = readFileSync(new URL('../config.ts', import.meta.url), 'utf-8')
    expect(src).toContain('return resolveEnvFor(detectPlatform(), detectEnvVersion())')
    expect(src).not.toContain("version === 'release'")
  })
})

describe('虚拟支付平台与支付环境门禁', () => {
  it('Mac 微信客户端不创建虚拟支付订单', () => {
    expect(virtualPaymentPlatformError('mac', 0)).toBe(COPY.messages.common.payMacUnsupported)
    expect(virtualPaymentPlatformError('mac', 1)).toBe(COPY.messages.common.payMacUnsupported)
    expect(virtualPaymentPlatformError('macos', 0)).toBe(COPY.messages.common.payMacUnsupported)
  })

  it('未知或开发者工具平台不能作为真实支付平台', () => {
    expect(virtualPaymentPlatformError('devtools', 0)).toContain('暂不支持')
    expect(virtualPaymentPlatformError('unknown', 0)).toContain('暂不支持')
  })

  it('iOS 现网允许支付，但 iOS 沙箱在下单前拒绝', () => {
    expect(virtualPaymentPlatformError('ios', 0)).toBeNull()
    expect(virtualPaymentPlatformError('ios', 1)).toContain('不支持虚拟支付沙箱')
  })

  it('Android 与 Windows 的现网/沙箱流程都可继续', () => {
    for (const platform of ['android', 'windows']) {
      expect(virtualPaymentPlatformError(platform, 0)).toBeNull()
      expect(virtualPaymentPlatformError(platform, 1)).toBeNull()
    }
  })

  it('Mac 提示必须在能量包和饼干充值两个购买入口创建订单之前显示', () => {
    const energy = readFileSync(new URL('../pages/me/energy/energy.ts', import.meta.url), 'utf-8')
    const cookies = readFileSync(new URL('../pages/me/cookies/cookies.ts', import.meta.url), 'utf-8')
    const cases: [string, string, string][] = [
      [energy, 'async onBuy(', 'createShopOrder(code)'],
      [cookies, 'async onRecharge()', 'createShopOrder(unit.code, qty)'],
    ]
    for (const [source, handler, orderCall] of cases) {
      const start = source.indexOf(handler)
      const body = source.slice(start)
      const modal = body.indexOf('title: COPY.messages.common.payPhoneTitle')
      const order = body.indexOf(orderCall)
      expect(modal).toBeGreaterThan(-1)
      expect(body).toContain('content: COPY.messages.common.payMacHint')
      expect(order).toBeGreaterThan(modal)
      expect(body.indexOf('return', modal)).toBeLessThan(order)
    }
  })
})
