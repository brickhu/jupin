import { describe, expect, it } from 'vitest'

import { pointsPeriodStart } from './site-rankings'

/**
 * 经验排行榜的时间窗（prd §7.4a）：北京时间自然日 / 自然周（周一起）/ 自然月（1 日起）。
 * 期望值都写成 UTC 时刻 —— 北京时间 00:00 = 前一天 16:00Z。
 */
describe('经验排行榜 · 日榜 / 周榜 / 月榜时间窗', () => {
  it('日榜从北京时间今天 00:00 起（跨日按北京时间切）', () => {
    // 2026-12-25（周五）10:00 北京时间
    expect(pointsPeriodStart('day', new Date('2026-12-25T02:00:00Z'))?.toISOString()).toBe(
      '2026-12-24T16:00:00.000Z',
    )
    // 2026-12-25 00:00 北京时间（UTC 仍是 12-24）
    expect(pointsPeriodStart('day', new Date('2026-12-24T16:00:00Z'))?.toISOString()).toBe(
      '2026-12-24T16:00:00.000Z',
    )
    // 2026-12-24 23:59 北京时间仍属前一天 → 起点是 12-23 16:00Z
    expect(pointsPeriodStart('day', new Date('2026-12-24T15:59:00Z'))?.toISOString()).toBe(
      '2026-12-23T16:00:00.000Z',
    )
    // 跨年：2027-01-01 00:30 北京时间
    expect(pointsPeriodStart('day', new Date('2026-12-31T16:30:00Z'))?.toISOString()).toBe(
      '2026-12-31T16:00:00.000Z',
    )
  })

  it('周榜从北京时间本周一 00:00 起', () => {
    // 2026-12-25（周五）10:00 北京时间
    expect(pointsPeriodStart('week', new Date('2026-12-25T02:00:00Z'))?.toISOString()).toBe(
      '2026-12-20T16:00:00.000Z',
    )
    // 周日 23:59 仍属本周
    expect(pointsPeriodStart('week', new Date('2026-12-27T15:59:00Z'))?.toISOString()).toBe(
      '2026-12-20T16:00:00.000Z',
    )
    // 周一 00:30 已经是新的一周
    expect(pointsPeriodStart('week', new Date('2026-12-20T16:30:00Z'))?.toISOString()).toBe(
      '2026-12-20T16:00:00.000Z',
    )
    // 上一个周日 23:59（北京时间）还属于上一周 → 周一 2026-12-14
    expect(pointsPeriodStart('week', new Date('2026-12-20T15:59:00Z'))?.toISOString()).toBe(
      '2026-12-13T16:00:00.000Z',
    )
  })

  it('月榜从北京时间本月 1 日 00:00 起（跨月 / 跨年都按北京时间切）', () => {
    expect(pointsPeriodStart('month', new Date('2026-12-25T02:00:00Z'))?.toISOString()).toBe(
      '2026-11-30T16:00:00.000Z',
    )
    // 12 月 1 日 00:07 北京时间
    expect(pointsPeriodStart('month', new Date('2026-11-30T16:07:00Z'))?.toISOString()).toBe(
      '2026-11-30T16:00:00.000Z',
    )
    // 11 月 30 日 23:59 北京时间仍是 11 月
    expect(pointsPeriodStart('month', new Date('2026-11-30T15:59:00Z'))?.toISOString()).toBe(
      '2026-10-31T16:00:00.000Z',
    )
    // 跨年：2026-01-01 00:00 北京时间
    expect(pointsPeriodStart('month', new Date('2025-12-31T16:00:00Z'))?.toISOString()).toBe(
      '2025-12-31T16:00:00.000Z',
    )
  })

  it('总榜不设时间窗', () => {
    expect(pointsPeriodStart('total', new Date('2026-12-25T02:00:00Z'))).toBeNull()
  })
})
