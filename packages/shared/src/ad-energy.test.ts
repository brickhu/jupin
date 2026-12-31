import { describe, expect, it } from 'vitest'

import { adErrorCategory, isAdFault } from './ad-energy'

/**
 * ⭐ 激励视频错误码分类（prd §7.7）：把「无合适广告 / 频控」这类正常波动
 *    与广告位审核 / 驳回 / 封禁 / 关闭、参数或单元无效、服务异常这些故障分开。
 */
describe('adErrorCategory —— 激励视频错误码分类', () => {
  it('1004 无合适广告 = 正常波动（不是故障）', () => {
    expect(adErrorCategory(1004)).toBe('no-fill')
    expect(isAdFault(1004)).toBe(false)
  })

  it('广告位状态 1005–1008 = 平台侧故障', () => {
    for (const code of [1005, 1006, 1007, 1008]) {
      expect(adErrorCategory(code)).toBe('platform')
      expect(isAdFault(code)).toBe(true)
    }
  })

  it('参数 / 单元配置 1001 / 1002 = 配置故障；服务 1000 / 1003 = 服务故障', () => {
    expect(adErrorCategory(1001)).toBe('config')
    expect(adErrorCategory(1002)).toBe('config')
    expect(adErrorCategory(1000)).toBe('service')
    expect(adErrorCategory(1003)).toBe('service')
    for (const code of [1000, 1001, 1002, 1003]) expect(isAdFault(code)).toBe(true)
  })

  it('未知 / 缺失错误码按 unknown 上报（需要排查，不当作正常波动）', () => {
    for (const code of [undefined, 0, 9999]) {
      expect(adErrorCategory(code)).toBe('unknown')
      expect(isAdFault(code)).toBe(true)
    }
  })
})
