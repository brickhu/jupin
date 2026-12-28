import { describe, expect, it } from 'vitest'
import type { ProfileLevelStat, ProfileWeekly } from '@jushuo/shared'

import {
  buildLevelRows,
  buildWeekChart,
  compactParts,
  niceAxisMax,
} from './profile-view'

const days = ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']

describe('个人主页 · 近 7 日表现', () => {
  it('niceAxisMax 在 90 内用 90，超过按 10 步进取 3 等分刻度', () => {
    expect(niceAxisMax(0)).toBe(90)
    expect(niceAxisMax(90)).toBe(90)
    expect(niceAxisMax(91)).toBe(120)
    expect(niceAxisMax(100)).toBe(120)
  })

  it('两条线：有 viewer 才画灰线；总分为 7 天之和', () => {
    const weekly: ProfileWeekly = {
      days,
      owner: [24, 40, 32, 46, 32, 78, 74],
      viewer: [20, 30, 25, 35, 30, 40, 40],
    }
    const chart = buildWeekChart(weekly)
    expect(chart.hasViewer).toBe(true)
    expect(chart.ownerTotal).toBe(326)
    expect(chart.viewerTotal).toBe(220)
    // 两条线 × 6 段；七天点 × 2；七个月轴
    expect(chart.segments.length).toBe(12)
    expect(chart.dots.length).toBe(14)
    expect(chart.xLabels.length).toBe(7)
    expect(chart.xLabels[6]?.last).toBe(true)
    expect(chart.xLabels[6]?.text).toBe('五')
  })

  it('viewer 为 null → 不画灰线，也不凭空造一条 0 线', () => {
    const chart = buildWeekChart({ days, owner: [0, 0, 0, 0, 0, 0, 0], viewer: null })
    expect(chart.hasViewer).toBe(false)
    expect(chart.viewerTotal).toBeNull()
    expect(chart.segments.length).toBe(6)
    expect(chart.dots.length).toBe(7)
    expect(chart.ownerTotal).toBe(0)
  })
})

describe('个人主页 · CEFR 金句参与统计', () => {
  const stats: ProfileLevelStat[] = [
    { level: 'A1', count: 18, minScore: 82.4, maxScore: 98.6 },
    { level: 'A2', count: 7, minScore: 70, maxScore: 80 },
    { level: 'B1', count: 0, minScore: null, maxScore: null },
  ]

  it('固定 A1→C2 六档；柱长按最大档等比例（最大 = 204rpx）', () => {
    const rows = buildLevelRows(stats)
    expect(rows.map((r) => r.level)).toEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])
    expect(rows[0]?.barWidth).toBe(204)
    expect(rows[1]?.barWidth).toBe(Math.round((204 * 7) / 18))
    expect(rows[2]?.barWidth).toBe(0)
    expect(rows[3]?.count).toBe(0)
  })

  it('范围用一位小数；没有参与显示 —（不是 0 - 0）', () => {
    const rows = buildLevelRows(stats)
    expect(rows[0]?.rangeText).toBe('82.4 - 98.6')
    expect(rows[2]?.rangeText).toBe('—')
    expect(rows[2]?.hasData).toBe(false)
  })

  it('积分 compact：9.9k 拆成数字 + 小单位', () => {
    expect(compactParts(9900)).toEqual({ main: '9.9', suffix: 'k' })
    expect(compactParts(0)).toEqual({ main: '0', suffix: '' })
  })
})
