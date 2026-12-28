import { describe, expect, it } from 'vitest'
import {
  findRepairPlan,
  parseRepairDatesParam,
  repairDateGroupsOf,
  repairPlanDatesTextOf,
  repairPlanKeyOf,
} from './repair-view'

describe('整段修复日期展示', () => {
  it('两天以内逐日列出', () => {
    expect(repairDateGroupsOf(['2026-12-18', '2026-12-19'])).toEqual(['12月18日', '12月19日'])
  })

  it('多天把连续日期合并成区间', () => {
    expect(
      repairDateGroupsOf([
        '2026-11-25',
        '2026-11-26',
        '2026-11-27',
        '2026-12-18',
        '2026-12-19',
      ]),
    ).toEqual(['11月25日–27日', '12月18日–19日'])
  })

  it('跨月区间保留两个月', () => {
    expect(repairDateGroupsOf(['2026-11-29', '2026-11-30', '2026-12-01'])).toEqual([
      '11月29日–12月1日',
    ])
  })

  it('方案摘要：2 天写「· 2 天」，多天写「· 共 N 天」', () => {
    expect(
      repairPlanDatesTextOf({
        dates: ['2026-12-18', '2026-12-19'],
        days: 2,
        cost: 400,
        restoredStreak: 30,
      }),
    ).toBe('12月18日、12月19日 · 2 天')
    expect(
      repairPlanDatesTextOf({
        dates: ['2026-11-25', '2026-11-26', '2026-11-27', '2026-12-18', '2026-12-19'],
        days: 5,
        cost: 1000,
        restoredStreak: 60,
      }),
    ).toBe('11月25日–27日、12月18日–19日 · 共 5 天')
  })
})

describe('查找 / 解析方案', () => {
  const plans = [
    { dates: ['2026-12-18', '2026-12-19'], days: 2, cost: 400, restoredStreak: 30 },
    {
      dates: ['2026-11-25', '2026-11-26', '2026-11-27', '2026-12-18', '2026-12-19'],
      days: 5,
      cost: 1000,
      restoredStreak: 60,
    },
  ]

  it('只按完整日期集合匹配，不接受单日 / 部分日期', () => {
    expect(findRepairPlan(plans, ['2026-12-19', '2026-12-18'])?.days).toBe(2)
    expect(findRepairPlan(plans, ['2026-12-18'])).toBeNull()
    expect(findRepairPlan(plans, ['2026-12-18', '2026-12-20'])).toBeNull()
  })

  it('参数解析 + 规范化', () => {
    expect(parseRepairDatesParam('2026-12-19,2026-12-18')).toEqual(['2026-12-18', '2026-12-19'])
    expect(parseRepairDatesParam('bad,2026-12-18')).toEqual(['2026-12-18'])
    expect(repairPlanKeyOf(['2026-12-19', '2026-12-18', '2026-12-18'])).toBe(
      '2026-12-18,2026-12-19',
    )
  })
})
