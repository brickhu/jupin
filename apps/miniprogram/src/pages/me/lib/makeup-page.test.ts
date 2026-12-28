import { describe, expect, it } from 'vitest'
import {
  makeupFailureTextOf,
  makeupTimelineOf,
  makeupUnavailableTextOf,
  monthDayText,
} from './makeup-page'

describe('补签页日期轴', () => {
  it('上次已读 → 缺口日（补签）→ 今天待读', () => {
    const t = makeupTimelineOf(['2026-12-25', '2026-12-26'])
    expect(t.lastReadText).toBe('12月24日')
    expect(t.cells.map((c) => [c.date, c.label, c.kind])).toEqual([
      ['2026-12-24', '已读', 'read'],
      ['2026-12-25', '补签', 'gap'],
      ['2026-12-26', '补签', 'gap'],
      ['2026-12-27', '今天待读', 'today'],
    ])
  })

  it('乱序 / 重复输入也按日期升序排', () => {
    const t = makeupTimelineOf(['2026-12-26', '2026-12-25', '2026-12-25'])
    expect(t.cells.map((c) => c.date)).toEqual([
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
    ])
  })

  it('空缺口 ⇒ 空日期轴', () => {
    expect(makeupTimelineOf([])).toEqual({ cells: [], lastReadText: '' })
  })

  it('日期文案不碰 Date 时区', () => {
    expect(monthDayText('2026-01-02')).toBe('1月2日')
  })
})

describe('补签失败 / 不可补文案', () => {
  it('四种 reason 各有用户能行动的说法', () => {
    expect(makeupFailureTextOf('already-read-today')).toContain('读之前')
    expect(makeupFailureTextOf('no-gap')).toContain('没有断档')
    expect(makeupFailureTextOf('too-long')).toContain('重新开始')
    expect(makeupFailureTextOf('not-enough-cookies', 80)).toContain('80')
  })

  it('断太久不说成失败', () => {
    expect(makeupUnavailableTextOf('too-long')).not.toContain('失败')
  })
})
