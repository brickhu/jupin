import { describe, expect, it } from 'vitest'
import {
  bestRankTextOf,
  bestSubtitleOf,
  checkInfoRowsOf,
  compareViewOf,
  deltaTextOf,
  engineLabelOf,
  formatSubmittedAt,
} from './check-view'

/**
 * ⚠️ 对比行 / 按钮是**用户点头的那几句话**（2026-12-11）：
 *    改一个字都算改需求，所以逐句钉死。
 */

describe('compareViewOf —— 对比行 + 大按钮', () => {
  it('⭐ 未破前高（稿里的那一种）', () => {
    const v = compareViewOf(98.7, 99.6)
    expect(v).toMatchObject({
      isUpdate: false,
      firstEver: false,
      prevText: '99.6',
      scoreText: '98.7',
      btnText: '未破前高，最佳战绩保留',
    })
  })

  it('⭐ 超越前高 ⇒ 按钮里有差值（整数不带 .0）', () => {
    const v = compareViewOf(88, 83)
    expect(v.isUpdate).toBe(true)
    expect(v.btnText).toBe('超越前高 5 分，更新最佳战绩')
  })

  it('差值不是整数时保留一位小数', () => {
    expect(deltaTextOf(2.34)).toBe('2.3')
    expect(deltaTextOf(5)).toBe('5')
  })

  it('⭐ 首次挑战（没有前高）', () => {
    const v = compareViewOf(88.25, null)
    expect(v).toMatchObject({ firstEver: true, isUpdate: false, prevText: '', btnText: '首次挑战，确认最佳战绩' })
    expect(v.scoreText).toBe('88.3')
  })

  it('同分算「保留」（文案与采纳判据 ≥ 是两件事，这里只决定说法）', () => {
    const v = compareViewOf(90, 90)
    expect(v.isUpdate).toBe(false)
    expect(v.btnText).toBe('未破前高，最佳战绩保留')
  })
})

describe('checkInfoRowsOf —— 展开的提交信息', () => {
  it('★ 四行：提交时间 / 引擎 / 第几次 / 时长', () => {
    const rows = checkInfoRowsOf({
      createdAt: '2026-12-11T07:04:00.000Z',
      engine: 'xfyun',
      attempts: 2,
      durationMs: 23000,
    })
    expect(rows.map((r) => r.label)).toEqual(['提交时间', '评测引擎', '第几次挑战', '录音时长'])
    expect(rows[1]?.value).toBe('讯飞语音评测')
    expect(rows[2]?.value).toBe('第 2 次')
    expect(rows[3]?.value).toBe('00:23')
  })

  it('⚠️ 缺字段的行直接不出现（不摆「—」）', () => {
    const rows = checkInfoRowsOf({ engine: null, attempts: null, durationMs: 0, createdAt: '' })
    expect(rows).toEqual([])
  })

  it('引擎代号 → 人话；认不出 ⇒ 空串', () => {
    expect(engineLabelOf('youdao')).toBe('有道语音评测')
    expect(engineLabelOf('mock')).toBe('Mock 测试引擎')
    expect(engineLabelOf(null)).toBe('')
    expect(engineLabelOf('mystery')).toBe('')
  })

  it('时间用本地时间格式化（不依赖 toLocaleString）', () => {
    expect(formatSubmittedAt('2026-12-11T07:04:00.000Z')).toMatch(/^2026-12-11 \d{2}:\d{2}$/)
    expect(formatSubmittedAt('not a date')).toBe('')
  })
})

describe('bestSubtitleOf / bestRankTextOf —— 「最佳战绩」页的两行文案', () => {
  it('稿里的那句：3 次、最高来自第 2 次', () => {
    expect(bestSubtitleOf(3, 2)).toBe('累计挑战3次，最高得分从第2次挑战中产生')
  })

  it('⚠️ 只有 1 次 / 序号对不上 ⇒ 只说次数（不编"从第 1 次产生"）', () => {
    expect(bestSubtitleOf(1, 1)).toBe('累计挑战1次')
    expect(bestSubtitleOf(3, null)).toBe('累计挑战3次')
    expect(bestSubtitleOf(3, 9)).toBe('累计挑战3次')
  })

  it('一次都没有 ⇒ 空串', () => {
    expect(bestSubtitleOf(0, null)).toBe('')
  })

  it('位列行：有名字有数才写', () => {
    expect(bestRankTextOf(1, 5)).toBe('位列第1，共5人参与')
    expect(bestRankTextOf(0, 5)).toBe('')
    expect(bestRankTextOf(1, 0)).toBe('')
  })
})
