import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AD_ENERGY_REWARD } from '@jushuo/shared'
import type { AdEnergyResponse } from '@jushuo/shared'

import {
  adClaimFailedText,
  adClaimErrorText,
  adErrorText,
  adFailureText,
  adRewardPromiseText,
  adRewardToast,
  forgetPendingClaim,
  readPendingClaims,
  rememberPendingClaim,
} from './ad-energy'

/**
 * ⭐ 守「看激励视频补能量」里**能被判断对错**的那几件事。
 *
 * ⚠️ 为什么值得写：这里的两个方向都对应**官方明文违规**（《小程序流量主行为规范》）：
 *    · 错误码映射错了 → 用户看到"小程序坏了"，于是反复点（而其实只是没有广告）；
 *    · 承诺与实发不同源 → 「播放后未下发所承诺的奖励」是二级违规。
 *    · 待补发队列坏了 → 用户看完广告白看，同样是那条违规。
 */

const memory = new Map<string, unknown>()

beforeEach(() => {
  memory.clear()
  vi.stubGlobal('wx', {
    getStorageSync: (k: string) => memory.get(k) ?? '',
    setStorageSync: (k: string, v: unknown) => memory.set(k, v),
  })
})

describe('adRewardPromiseText —— 承诺文案只能来自 shared 常量', () => {
  it('承诺与实发同源（文案里的数字来自 shared 常量 AD_ENERGY_REWARD）', () => {
    expect(adRewardPromiseText()).toContain(String(AD_ENERGY_REWARD) + '%')
    expect(adRewardPromiseText()).toContain('能量')
  })
})

describe('adErrorText —— 激励视频错误码', () => {
  it('1004（无合适广告，最常见）说"稍后再试"而不是"失败"', () => {
    expect(adErrorText(1004)).toContain('没有合适的广告')
  })

  it('1005 审核中 / 1006 驳回 / 1007 封禁 / 1008 关闭 → 各自展示具体原因', () => {
    expect(adErrorText(1005)).toContain('审核')
    expect(adErrorText(1006)).toContain('驳回')
    expect(adErrorText(1007)).toContain('封禁')
    expect(adErrorText(1008)).toContain('关闭')
    const texts = [1005, 1006, 1007, 1008].map((c) => adErrorText(c))
    expect(new Set(texts).size).toBe(4)
  })

  it('1000 / 1001 / 1002 / 1003 也各有具体原因，不都叫加载失败', () => {
    expect(adErrorText(1000)).toContain('服务异常')
    expect(adErrorText(1001)).toContain('参数错误')
    expect(adErrorText(1002)).toContain('单元无效')
    expect(adErrorText(1003)).toContain('内部错误')
  })

  it('未知错误码带码本身；网络 / 超时分开；缺失码也不留空', () => {
    expect(adErrorText(9999)).toContain('9999')
    expect(adErrorText(undefined, 'request:fail timeout')).toContain('超时')
    expect(adErrorText(undefined, 'request:fail network')).toContain('网络')
    expect(adFailureText({ errMsg: 'load:fail timeout' })).toContain('超时')
    expect(adErrorText(undefined)).toBeTruthy()
  })
})

describe('adRewardToast —— 三种"成功"必须分清', () => {
  const res = (patch: Partial<AdEnergyResponse>): AdEnergyResponse => ({
    ok: true,
    energyGained: 0,
    energy: 3,
    ...patch,
  })

  it('真发了 → 报「能量补给20%」（数字与 shared 常量同源）', () => {
    expect(adRewardToast(res({ energyGained: AD_ENERGY_REWARD }))).toBe(
      '能量补给' + AD_ENERGY_REWARD + '%',
    )
    expect(adRewardToast(res({ energyGained: AD_ENERGY_REWARD }))).toBe('能量补给20%')
  })

  it('重放（ok 但没发）→ **不弹**：点数早在账上，再说一次 +1 是假的', () => {
    expect(adRewardToast(res({ energyGained: 0 }))).toBeNull()
  })

  it('服务端受理成待补（pending）→ 明确说到账后会通知', () => {
    expect(adRewardToast(res({ energyGained: 0, pending: true }))).toContain('到账后会通知')
  })

  it('too-soon → 一句人话（正常用户看不到，只有脚本会撞上）', () => {
    expect(adRewardToast(res({ ok: false, reason: 'too-soon' }))).toContain('慢一点')
  })

  it('其它失败 → 也要有反馈（用户刚看完广告，静默最糟）', () => {
    expect(adRewardToast(res({ ok: false, reason: 'unavailable' }))).toBeTruthy()
  })
})

describe('待补发队列 —— 「承诺了必须发」的机制', () => {
  it('记下 → 读回；同一笔记两次不会变成两条', () => {
    rememberPendingClaim('ad-1')
    rememberPendingClaim('ad-1')
    rememberPendingClaim('ad-2')
    expect(readPendingClaims()).toEqual(['ad-1', 'ad-2'])
  })

  it('空 id 不记（否则会往队列里塞垃圾）', () => {
    rememberPendingClaim('')
    expect(readPendingClaims()).toEqual([])
  })

  it('补发成功后抹掉这一笔，别的不动', () => {
    rememberPendingClaim('ad-1')
    rememberPendingClaim('ad-2')
    forgetPendingClaim('ad-1')
    expect(readPendingClaims()).toEqual(['ad-2'])
  })

  it('存了非数组 / 坏 JSON → 当"没有待补"，**绝不抛**', () => {
    memory.set('ad_energy_pending', '{不是数组')
    expect(readPendingClaims()).toEqual([])
    memory.set('ad_energy_pending', { nope: true })
    expect(readPendingClaims()).toEqual([])
    memory.set('ad_energy_pending', ['ok', 123, null, ''])
    expect(readPendingClaims()).toEqual(['ok'])
  })

  it('有条数上限：坏数据不会永久占着本地存储', () => {
    for (let i = 0; i < 20; i++) rememberPendingClaim('ad-' + i)
    expect(readPendingClaims()).toHaveLength(5)
    /** ⚠️ 保留的是**最近**的几笔 —— 老的那几笔早已过了能补的时间 */
    expect(readPendingClaims()).toContain('ad-19')
  })

  it('存储写不进去（满了 / 被禁）时**不抛** —— 发奖主路不该被本地存储拖垮', () => {
    vi.stubGlobal('wx', {
      getStorageSync: () => [],
      setStorageSync: () => {
        throw new Error('storage full')
      },
    })
    expect(() => rememberPendingClaim('ad-x')).not.toThrow()
    expect(() => forgetPendingClaim('ad-x')).not.toThrow()
  })

  it('兜底文案承诺"稍后重试 / 到账后通知" —— 与本地重试 + 服务端待补机制同时存在', () => {
    expect(adClaimFailedText()).toContain('重试')
    expect(adClaimFailedText()).toContain('通知')
  })

  it('发奖请求失败时用请求层给的具体原因，缺了才兜底', () => {
    expect(adClaimErrorText(new Error('服务正在启动中'))).toBe('服务正在启动中')
    expect(adClaimErrorText(undefined)).toBeTruthy()
  })
})
