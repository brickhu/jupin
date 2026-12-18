import { describe, expect, it } from 'vitest'

import {
  ENERGY_PASS_DAY_MS,
  energyDisplay,
  energyPassEndAt,
  energyPassEndText,
  energyPassExpireText,
  energyPassRemainingText,
  isEnergyPassActive,
} from './energy-pass'

const at = (iso: string): Date => new Date(iso)

describe('无限能量包 · 有效期', () => {
  it('没买过时从现在开始算', () => {
    const now = at('2026-12-06T10:00:00+08:00')
    expect(energyPassEndAt(null, 1, now).getTime()).toBe(now.getTime() + ENERGY_PASS_DAY_MS)
  })

  it('过期之后再买，从这次购买时刻开始（不回溯）', () => {
    const now = at('2026-12-06T10:00:00+08:00')
    const old = at('2026-12-01T10:00:00+08:00')
    expect(energyPassEndAt(old, 30, now).getTime()).toBe(now.getTime() + 30 * ENERGY_PASS_DAY_MS)
  })

  it('⭐ 还在生效时再买，从现有截止日往后叠（提前续费不吃亏）', () => {
    const now = at('2026-12-06T10:00:00+08:00')
    const cur = at('2026-12-20T10:00:00+08:00')
    expect(energyPassEndAt(cur, 30, now).getTime()).toBe(cur.getTime() + 30 * ENERGY_PASS_DAY_MS)
  })

  it('天数为 0 / 非法时不改动截止日（幂等）', () => {
    const now = at('2026-12-06T10:00:00+08:00')
    for (const days of [0, -5, Number.NaN]) {
      expect(energyPassEndAt(null, days, now).getTime()).toBe(now.getTime())
    }
  })

  it('截止时刻严格结束：等于 now 时已不生效', () => {
    const now = at('2026-12-07T10:00:00+08:00')
    expect(isEnergyPassActive(now, now)).toBe(false)
    expect(isEnergyPassActive(new Date(now.getTime() + 1), now)).toBe(true)
    expect(isEnergyPassActive(now.toISOString(), now)).toBe(false)
  })

  it('坏值 / 空值按没生效处理 —— 不能让坏数据把能量变成无限', () => {
    const now = at('2026-12-06T10:00:00+08:00')
    for (const v of [null, undefined, '', 'not-a-date']) {
      expect(isEnergyPassActive(v, now)).toBe(false)
    }
  })
})

describe('无限能量包 · 展示', () => {
  it('生效期显示 ♾️ + 截止日（不再显示百分比）', () => {
    const now = at('2026-12-06T10:00:00+08:00')
    const until = new Date(2026, 11, 7, 10, 0, 0)
    const d = energyDisplay(80, until, now)
    expect(d.infinite).toBe(true)
    expect(d.text).toBe('♾️')
    expect(d.endText).toBe('截止2026年12月07日')
  })

  it('没生效时显示百分比（夹在 0–100）', () => {
    const now = at('2026-12-06T10:00:00+08:00')
    expect(energyDisplay(80, null, now)).toEqual({ infinite: false, text: '80%', endText: '' })
    expect(energyDisplay(140, null, now).text).toBe('100%')
    expect(energyDisplay(-3, null, now).text).toBe('0%')
  })

  it('截止文案对非法值返回空串（调用方据此不渲染那一行）', () => {
    expect(energyPassEndText(null)).toBe('')
    expect(energyPassEndText('nope')).toBe('')
  })
})

describe('无限能量激活 flash 的失效文案', () => {
  it('日期 + 时分（24 小时、两位补零）+ 失效', () => {
    expect(energyPassExpireText(new Date(2026, 11, 20, 9, 5, 59))).toBe('2026年12月20日09:05失效')
    expect(energyPassExpireText(new Date(2026, 0, 2, 23, 7, 0))).toBe('2026年01月02日23:07失效')
  })

  it('ISO 串也按本机时区解析；坏值 / 空值返回空串', () => {
    const local = new Date(2026, 11, 20, 11, 45)
    expect(energyPassExpireText(local.toISOString())).toBe('2026年12月20日11:45失效')
    for (const v of [null, undefined, '', 'not-a-date']) expect(energyPassExpireText(v)).toBe('')
  })
})

describe('无限能量 · 余额下方的剩余时间文案（用户 2026-12-18）', () => {
  const now = at('2026-12-18T19:00:00+08:00')

  it('♾️无限能量将于N天N小时后失效；小时向上取整（刚买 1 天包 = 1天0小时）', () => {
    const day = (h: number) => new Date(now.getTime() + h * 3_600_000)
    expect(energyPassRemainingText(day(24), now)).toBe('♾️无限能量将于1天0小时后失效')
    expect(energyPassRemainingText(day(24.5), now)).toBe('♾️无限能量将于1天1小时后失效')
    expect(energyPassRemainingText(day(30 * 24), now)).toBe('♾️无限能量将于30天0小时后失效')
    // 剩不到 1 小时 → 0天1小时（不是 0天0小时）
    expect(energyPassRemainingText(new Date(now.getTime() + 60_000), now)).toBe('♾️无限能量将于0天1小时后失效')
  })

  it('已过期 / 刚好到期 / 坏值 → 空串（不渲染）', () => {
    for (const v of [null, undefined, '', 'not-a-date', now, new Date(now.getTime() - 1)]) {
      expect(energyPassRemainingText(v, now)).toBe('')
    }
  })
})
